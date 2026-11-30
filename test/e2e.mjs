// Prueba end-to-end: crea presentación y slides por API, abre una sesión,
// conecta presentador y participantes por Socket.IO, envía votos y verifica
// la agregación en vivo y el historial persistido.
// Requiere el servidor corriendo (npm start) y DATABASE_URL válido.
import { io } from 'socket.io-client';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
let failures = 0;

function check(name, cond, extra = '') {
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
}

const api = async (path, method = 'GET', body) => {
  const res = await fetch(BASE + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.status === 204 ? null : res.json();
};

const connect = () => io(BASE, { transports: ['websocket'] });
const emit = (sock, ev, data) => new Promise((res) => sock.emit(ev, data, res));
const once = (sock, ev) => new Promise((res) => sock.once(ev, res));

// ── 1. Crear presentación y slides ─────────────────────────────────
const pres = await api('/presentations', 'POST', { name: 'Prueba E2E' });
check('Crear presentación', !!pres.id);

const sChoice = await api(`/presentations/${pres.id}/slides`, 'POST', {
  type: 'choice',
  config: { question: '¿Color favorito?', options: ['Rojo', 'Azul', 'Verde'], chart: 'bars' },
});
const sCloud = await api(`/presentations/${pres.id}/slides`, 'POST', {
  type: 'wordcloud', config: { question: 'Una palabra', entries: 2 },
});
const sQuiz = await api(`/presentations/${pres.id}/slides`, 'POST', {
  type: 'quiz_select',
  config: { question: '¿2+2?', options: ['3', '4', '5'], correct: 1, timeLimit: 30 },
});
const sBoard = await api(`/presentations/${pres.id}/slides`, 'POST', {
  type: 'leaderboard', config: { question: 'Clasificación', top: 10 },
});
check('Crear 4 slides', sChoice.id && sCloud.id && sQuiz.id && sBoard.id);

// ── 2. Abrir sesión ────────────────────────────────────────────────
const ses = await api(`/presentations/${pres.id}/sessions`, 'POST');
check('Crear sesión con código de 6 dígitos', /^\d{6}$/.test(ses.code), ses.code);

// ── 3. Presentador ────────────────────────────────────────────────
const presenter = connect();
const pJoin = await emit(presenter, 'presenter:join', { sessionId: ses.id });
check('Presentador se une', !pJoin.error && pJoin.slides.length === 4);

// ── 4. Participantes votan el slide "choice" ───────────────────────
const voters = [];
for (const [name, optIdx] of [['Ana', 0], ['Luis', 1], ['Marta', 1]]) {
  const v = connect();
  const j = await emit(v, 'participant:join', { code: ses.code, name });
  check(`${name} se une`, !j.error && !!j.token);
  voters.push({ sock: v, name, optIdx });
}

const resultsPromise = once(presenter, 'results:update');
for (const v of voters) {
  const r = await emit(v.sock, 'participant:submit',
    { slideId: sChoice.id, payload: { selected: v.optIdx } });
  check(`${v.name} vota`, r.ok === true);
}
const live = await resultsPromise;
check('Presentador recibe resultados en vivo', live.slideId === sChoice.id);

const agg = await emit(voters[0].sock, 'participant:submit',
  { slideId: sChoice.id, payload: { selected: 2 } }); // Ana cambia su voto
check('Cambio de voto (upsert)', agg.ok === true);

// ── 5. Cambiar a wordcloud y votar ─────────────────────────────────
const sl = await emit(presenter, 'presenter:slide', { index: 1 });
check('Cambio de slide', sl.ok === true);
await emit(voters[0].sock, 'participant:submit',
  { slideId: sCloud.id, payload: { words: ['gato', 'Gato'] } });
await emit(voters[1].sock, 'participant:submit',
  { slideId: sCloud.id, payload: { words: ['perro'] } });

// ── 6. Quiz con puntuación ─────────────────────────────────────────
await emit(presenter, 'presenter:slide', { index: 2 });
presenter.emit('presenter:start-question', { slideId: sQuiz.id, timeLimit: 30 });
await new Promise((r) => setTimeout(r, 300));
const q1 = await emit(voters[0].sock, 'participant:submit',
  { slideId: sQuiz.id, payload: { selected: 1 } }); // correcta
const q2 = await emit(voters[1].sock, 'participant:submit',
  { slideId: sQuiz.id, payload: { selected: 0 } }); // incorrecta
check('Respuesta correcta puntúa', q1.earned > 900, `${q1.earned} pts`);
check('Respuesta incorrecta no puntúa', q2.earned === 0);

// ── 7. Leaderboard ─────────────────────────────────────────────────
const lb = await emit(presenter, 'presenter:slide', { index: 3 });
check('Leaderboard ordenado', lb.results.board[0]?.name === 'Ana', JSON.stringify(lb.results.board));

// ── 8. Finalizar y verificar historial ─────────────────────────────
await emit(presenter, 'presenter:end', {});
const hist = await api(`/presentations/${pres.id}/history`);
check('Historial registra la sesión', hist.length === 1 && hist[0].status === 'ended');
check('Historial cuenta participantes', hist[0].participant_count === 3);

const full = await api(`/sessions/${ses.id}/results`);
const choiceRes = full.results.find((r) => r.slide.id === sChoice.id).results;
check('Historial: votos choice [0,2,1]', JSON.stringify(choiceRes.counts) === '[0,2,1]',
  JSON.stringify(choiceRes.counts));
const cloudRes = full.results.find((r) => r.slide.id === sCloud.id).results;
const gato = cloudRes.words.find(([w]) => w === 'gato');
check('Historial: wordcloud normaliza mayúsculas', gato?.[1] === 2, JSON.stringify(cloudRes.words));
const quizRes = full.results.find((r) => r.slide.id === sQuiz.id).results;
check('Historial: quiz counts', JSON.stringify(quizRes.counts) === '[1,1,0]',
  JSON.stringify(quizRes.counts));

// Un código inválido debe rechazarse
const bad = connect();
const badJoin = await emit(bad, 'participant:join', { code: '000000', name: 'X' });
check('Código inválido rechazado', !!badJoin.error);

// Limpieza
await api(`/presentations/${pres.id}`, 'DELETE');
[presenter, bad, ...voters.map((v) => v.sock)].forEach((s) => s.close());

console.log(failures === 0 ? '\n🎉 TODAS LAS PRUEBAS PASARON' : `\n💥 ${failures} pruebas fallaron`);
process.exit(failures === 0 ? 0 : 1);
