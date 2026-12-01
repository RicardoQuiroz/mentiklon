// Vista del participante (versión Supabase): unirse con código y votar.
// El cambio de slide y el inicio del quiz llegan por Realtime (tabla sessions);
// las respuestas se insertan directamente en la tabla responses.
import { quizScore, isQuizCorrect } from './aggregate.js';
import {
  getLiveSessionByCode, getPresentation, joinParticipant, submitResponse,
  hasResponded, getResponses, addScore, watchSession, esc, qs,
} from './supa.js';
import { initDark } from './ui.js';
import { mediaHTML, shieldMedia } from './media.js';
import { applyTheme, themeOf } from './render.js';

initDark();
{
  const img = document.createElement('img'); img.src = 'img/logo.png'; img.alt = '';
  document.querySelector('.logo').prepend(img);
}

const $ = (id) => document.getElementById(id);

let session = null;
let slides = [];
let participant = null;
let state = { slide: null, index: 0, score: 0 };
let quizState = null;      // {slideId, startedAt, timeLimit}
let countdownInt = null;
let unwatch = null;

// Enlace directo (?code=123456, también desde el QR): el código ya viene puesto
const urlCode = (qs('code') || qs('c') || location.hash.slice(1) || '').replace(/\D/g, '');
if (urlCode.length === 6) {
  $('code').value = urlCode;
  $('codeShown').textContent = urlCode.replace(/(\d{3})(\d{3})/, '$1 $2');
  $('codeChip').hidden = false;
  $('codeField').hidden = true;
  $('name').focus();
}
// Dentro de un iframe (embed.html): al terminar, volver a la sala de espera
const embedToken = /^[0-9a-f-]{36}$/i.test(qs('embed') || '') ? qs('embed') : null;
function backToEmbed(delayMs) {
  if (!embedToken) return;
  const url = new URL('embed.html', location.href);
  url.searchParams.set('t', embedToken);
  if (qs('q') === '0') url.searchParams.set('q', '0');
  setTimeout(() => location.replace(url), delayMs);
}
if (embedToken) {
  document.body.classList.add('is-embed');
  // Recordar el nombre para las siguientes actividades del curso
  try { $('name').value = localStorage.getItem('menti_name') || ''; } catch { /* almacenamiento bloqueado */ }
}

$('changeCode').onclick = () => {
  $('codeChip').hidden = true; $('codeField').hidden = false; $('code').value = ''; $('code').focus();
};
$('name').addEventListener('keyup', (e) => e.key === 'Enter' && join());

$('joinBtn').onclick = join;
$('code').addEventListener('keyup', (e) => e.key === 'Enter' && join());

async function join() {
  try {
    const code = $('code').value.replace(/\D/g, '');
    if (code.length !== 6) { $('joinErr').textContent = 'El código tiene 6 dígitos'; return; }

    session = await getLiveSessionByCode(code);
    if (!session) {
      $('joinErr').textContent = embedToken ? 'La sesión ya terminó. Volviendo a la sala de espera…' : 'Código no válido o sesión finalizada';
      backToEmbed(2500);
      return;
    }
    if (embedToken) {
      try { localStorage.setItem('menti_name', $('name').value.trim()); } catch { /* almacenamiento bloqueado */ }
    }

    const token = sessionStorage.getItem('menti_token');
    participant = await joinParticipant(session.id, $('name').value.trim() || 'Anónimo', token);
    sessionStorage.setItem('menti_token', participant.token);
    state.score = participant.score || 0;
    if (state.score) $('scoreP').textContent = `⭐ ${state.score}`;

    const pres = await getPresentation(session.presentation_id);
    slides = pres.slides;
    applyTheme($('wrap'), themeOf(pres), { scale: 0.6, followDark: true });
    quizState = session.quiz_state;

    $('joinCard').hidden = true;
    $('voteCard').hidden = false;

    unwatch = watchSession(session.id, {
      onSession: onSessionChange,
      onResponse: onResponseChange,
    });

    await setSlide(session.current_slide);
  } catch (e) {
    $('joinErr').textContent = e.message;
  }
}

// Cambios en la sesión: slide actual, inicio de quiz o fin
function onSessionChange(row) {
  if (row.status === 'ended') {
    stopCountdown();
    $('questionP').textContent = 'La sesión ha finalizado';
    $('mediaP').hidden = true;
    $('voteBody').innerHTML = '<p class="sent-note">¡Gracias por participar! 🎉</p>'
      + (embedToken ? '<p class="embed-back">Volviendo a la sala de espera…</p>' : '');
    unwatch?.();
    backToEmbed(6000);
    return;
  }
  const prevQuiz = JSON.stringify(quizState);
  quizState = row.quiz_state;
  if (row.current_slide !== state.index) {
    stopCountdown();
    setSlide(row.current_slide);
  } else if (quizState && JSON.stringify(quizState) !== prevQuiz
             && quizState.slideId === state.slide?.id) {
    const elapsed = Math.floor((Date.now() - quizState.startedAt) / 1000);
    startCountdown(Math.max(0, quizState.timeLimit - elapsed));
  }
}

// Q&A: refresca la lista de preguntas para poder votar las nuevas
async function onResponseChange() {
  if (state.slide?.type === 'qa') {
    const rs = await getResponses(session.id, state.slide.id);
    renderQAList(rs);
  }
}

async function setSlide(index) {
  state.index = index;
  state.slide = slides[index] || null;
  $('pos').textContent = slides.length ? `${index + 1} / ${slides.length}` : '';
  $('timerP').textContent = '';
  if (!state.slide) {
    $('questionP').textContent = 'Espera a que empiece…';
    $('mediaP').hidden = true;
    $('voteBody').innerHTML = '';
    return;
  }
  $('questionP').textContent = state.slide.config.question || '';
  const qm = state.slide.config.media;
  $('mediaP').innerHTML = qm ? mediaHTML(qm, 'question') : '';
  $('mediaP').hidden = !qm;
  const answered = state.slide.type !== 'qa'
    && await hasResponded(session.id, state.slide.id, participant.id);
  if (answered) return sent();
  const results = state.slide.type === 'qa'
    ? await getResponses(session.id, state.slide.id) : null;
  renderVote(state.slide, results);
}

// ── Envío de respuestas ────────────────────────────────────────────
async function submit(payload, after) {
  try {
    const slide = state.slide;
    await submitResponse(session.id, slide.type, slide.id, participant.id, payload);

    // Puntuación de quiz (calculada en el cliente)
    if (['quiz_select', 'quiz_type'].includes(slide.type)) {
      const timeLimit = quizState?.timeLimit ?? slide.config.timeLimit ?? 30;
      const elapsed = quizState && quizState.slideId === slide.id
        ? Date.now() - quizState.startedAt : timeLimit * 1000;
      const earned = quizScore(isQuizCorrect(slide, payload), elapsed, timeLimit);
      if (earned > 0) {
        await addScore(participant, earned);
        state.score += earned;
        $('scoreP').textContent = `⭐ ${state.score}`;
      }
      return after ? after() : sentQuiz(earned);
    }
    after ? after() : sent();
  } catch (e) { alert(e.message); }
}

function sent() {
  $('voteBody').innerHTML = '<p class="sent-note">✓ Respuesta enviada.<br>Mira la pantalla del presentador.</p>';
}
function sentQuiz(earned) {
  $('voteBody').innerHTML = `<p class="sent-note">${earned > 0 ? `✓ ¡Correcto! +${earned} puntos` : '✗ Respuesta registrada'}</p>`;
}

function startCountdown(timeLimit) {
  stopCountdown();
  let left = timeLimit;
  $('timerP').textContent = `⏱ ${left}s`;
  countdownInt = setInterval(() => {
    left--;
    $('timerP').textContent = left > 0 ? `⏱ ${left}s` : '⏱ ¡Tiempo!';
    if (left <= 0) stopCountdown(true);
  }, 1000);
}
function stopCountdown(keep) {
  clearInterval(countdownInt); countdownInt = null;
  if (!keep) $('timerP').textContent = '';
}

// ── UI de voto por tipo ────────────────────────────────────────────
function renderVote(slide, results) {
  const body = $('voteBody');
  const c = slide.config;
  body.innerHTML = '';

  switch (slide.type) {
    case 'choice': return voteChoice(body, c);
    case 'wordcloud': return voteWordcloud(body, c);
    case 'open': return voteOpen(body);
    case 'scales': return voteScales(body, c);
    case 'ranking': return voteRanking(body, c);
    case 'qa': return voteQA(body, results);
    case 'quiz_select': return voteQuizSelect(body, c);
    case 'quiz_type': return voteQuizType(body);
    case 'leaderboard':
      body.innerHTML = '<p class="sent-note">🏆 Mira la clasificación en pantalla</p>'; return;
    case 'points100': return votePoints100(body, c);
    case 'grid2x2': return voteGrid(body, c);
    case 'guess': return voteGuess(body, c);
    case 'pin': return votePin(body, c);
    case 'form': return voteForm(body, c);
    default: body.innerHTML = '<p class="center-note">Tipo no soportado</p>';
  }
}

// Opción votable con su medio opcional (div en vez de <button> para que
// el reproductor de audio/video o YouTube funcione dentro)
function optionEl(text, media) {
  const b = document.createElement('div');
  b.className = 'vote-option';
  b.setAttribute('role', 'button');
  b.tabIndex = 0;
  b.innerHTML = `${media ? mediaHTML(media, 'option') : ''}<span>${esc(text)}</span>`;
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } });
  shieldMedia(b);
  return b;
}

function voteChoice(body, c) {
  const wrap = document.createElement('div');
  wrap.className = 'vote-options';
  const selected = new Set();
  c.options.forEach((opt, i) => {
    const b = optionEl(opt, c.optionMedia?.[i]);
    b.onclick = () => {
      if (c.multiple) {
        selected.has(i) ? selected.delete(i) : selected.add(i);
        b.classList.toggle('selected');
      } else {
        selected.clear(); selected.add(i);
        wrap.querySelectorAll('.vote-option').forEach((x) => x.classList.remove('selected'));
        b.classList.add('selected');
      }
    };
    wrap.appendChild(b);
  });
  body.appendChild(wrap);
  addSend(body, () => {
    if (!selected.size) return;
    const sel = [...selected];
    submit({ selected: c.multiple ? sel : sel[0] });
  });
}

function voteWordcloud(body, c) {
  const n = c.entries || 1;
  const inputs = [];
  for (let i = 0; i < n; i++) {
    const inp = document.createElement('input');
    inp.className = 'input';
    inp.style.marginBottom = '8px';
    inp.maxLength = 30;
    inp.placeholder = `Palabra ${i + 1}`;
    inputs.push(inp); body.appendChild(inp);
  }
  addSend(body, () => {
    const words = inputs.map((i) => i.value.trim()).filter(Boolean);
    if (words.length) submit({ words });
  });
}

function voteOpen(body) {
  const ta = document.createElement('textarea');
  ta.className = 'input'; ta.rows = 4; ta.maxLength = 400;
  ta.placeholder = 'Escribe tu respuesta…';
  body.appendChild(ta);
  addSend(body, () => ta.value.trim() && submit({ text: ta.value.trim() }));
}

function voteScales(body, c) {
  const values = c.statements.map(() => Math.round((c.min + c.max) / 2));
  c.statements.forEach((st, i) => {
    const row = document.createElement('div');
    row.className = 'slider-row';
    row.innerHTML = `<div class="lbl"><span>${esc(st)}</span><b id="v${i}">${values[i]}</b></div>`;
    const r = document.createElement('input');
    r.type = 'range'; r.min = c.min; r.max = c.max; r.value = values[i];
    r.oninput = () => { values[i] = +r.value; row.querySelector(`#v${i}`).textContent = r.value; };
    row.appendChild(r);
    body.appendChild(row);
  });
  addSend(body, () => submit({ values }));
}

function voteRanking(body, c) {
  let order = c.items.map((_, i) => i);
  const wrap = document.createElement('div');
  wrap.className = 'rank-vote';
  const draw = () => {
    wrap.innerHTML = '';
    order.forEach((itemIdx, pos) => {
      const row = document.createElement('div');
      row.className = 'item';
      row.innerHTML = `<b>${pos + 1}º</b>${c.itemMedia?.[itemIdx] ? mediaHTML(c.itemMedia[itemIdx], 'thumb') : ''}<span>${esc(c.items[itemIdx])}</span>
        <span class="arrows">
          <button class="btn small secondary" data-d="-1" ${pos === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn small secondary" data-d="1" ${pos === order.length - 1 ? 'disabled' : ''}>↓</button>
        </span>`;
      row.querySelectorAll('button').forEach((b) => {
        b.onclick = () => {
          const d = +b.dataset.d;
          [order[pos], order[pos + d]] = [order[pos + d], order[pos]];
          draw();
        };
      });
      wrap.appendChild(row);
    });
  };
  draw();
  body.appendChild(wrap);
  addSend(body, () => submit({ order }));
}

function voteQA(body, results) {
  const ta = document.createElement('textarea');
  ta.className = 'input'; ta.rows = 2; ta.maxLength = 300;
  ta.placeholder = 'Escribe tu pregunta…';
  body.appendChild(ta);
  const send = document.createElement('button');
  send.className = 'btn'; send.style.cssText = 'width:100%;margin:10px 0';
  send.textContent = 'Enviar pregunta';
  send.onclick = () => {
    if (!ta.value.trim()) return;
    submit({ kind: 'question', text: ta.value.trim() }, () => { ta.value = ''; });
  };
  body.appendChild(send);
  const list = document.createElement('div');
  list.id = 'qaVoteList'; list.className = 'vote-options';
  body.appendChild(list);
  if (results) renderQAList(results);
}

function renderQAList(responses) {
  const list = document.getElementById('qaVoteList');
  if (!list) return;
  const voted = new Set(JSON.parse(sessionStorage.getItem('menti_qa_votes') || '[]'));
  const upvotes = {};
  const questions = [];
  for (const r of responses) {
    if (r.payload.kind === 'upvote') upvotes[r.payload.qid] = (upvotes[r.payload.qid] || 0) + 1;
    else if (r.payload.text) questions.push({ id: r.id, text: r.payload.text });
  }
  list.innerHTML = '';
  for (const question of questions) {
    const b = document.createElement('button');
    b.className = 'vote-option' + (voted.has(question.id) ? ' selected' : '');
    b.innerHTML = `▲ ${upvotes[question.id] || 0} &nbsp; ${esc(question.text)}`;
    b.disabled = voted.has(question.id);
    b.onclick = () => {
      voted.add(question.id);
      sessionStorage.setItem('menti_qa_votes', JSON.stringify([...voted]));
      submit({ kind: 'upvote', qid: question.id }, () => {});
      b.disabled = true; b.classList.add('selected');
    };
    list.appendChild(b);
  }
}

function voteQuizSelect(body, c) {
  const wrap = document.createElement('div');
  wrap.className = 'vote-options';
  let done = false;
  c.options.forEach((opt, i) => {
    const b = optionEl(opt, c.optionMedia?.[i]);
    b.onclick = () => {
      if (done) return;
      done = true;
      b.classList.add('selected');
      submit({ selected: i });
    };
    wrap.appendChild(b);
  });
  body.appendChild(wrap);
}

function voteQuizType(body) {
  const inp = document.createElement('input');
  inp.className = 'input'; inp.placeholder = 'Tu respuesta…'; inp.maxLength = 100;
  body.appendChild(inp);
  addSend(body, () => inp.value.trim() && submit({ text: inp.value.trim() }));
}

function votePoints100(body, c) {
  const points = c.options.map(() => 0);
  const left = document.createElement('p');
  left.style.cssText = 'font-weight:800;text-align:center';
  const send = document.createElement('button');
  const update = () => {
    const used = points.reduce((a, b) => a + b, 0);
    left.textContent = `Te quedan ${100 - used} puntos`;
    send.disabled = used !== 100;
  };
  c.options.forEach((opt, i) => {
    const row = document.createElement('div');
    row.className = 'slider-row';
    row.innerHTML = `${c.optionMedia?.[i] ? mediaHTML(c.optionMedia[i], 'option') : ''}<div class="lbl"><span>${esc(opt)}</span><b>0</b></div>`;
    const r = document.createElement('input');
    r.type = 'range'; r.min = 0; r.max = 100; r.value = 0;
    r.oninput = () => {
      const others = points.reduce((a, b, j) => (j === i ? a : a + b), 0);
      points[i] = Math.min(+r.value, 100 - others);
      r.value = points[i];
      row.querySelector('b').textContent = points[i];
      update();
    };
    row.appendChild(r);
    body.appendChild(row);
  });
  send.className = 'btn'; send.style.cssText = 'width:100%;margin-top:10px';
  send.textContent = 'Enviar'; send.disabled = true;
  send.onclick = () => submit({ points });
  body.append(left, send);
  update();
}

function voteGrid(body, c) {
  const placed = c.options.map(() => null);
  let activeOpt = 0;
  const tabs = document.createElement('div');
  tabs.className = 'vote-options';
  tabs.style.marginBottom = '10px';
  const target = document.createElement('div');
  target.className = 'grid-target';
  target.innerHTML = `<span class="axis-x">${esc(c.xLabel)} →</span><span class="axis-y">${esc(c.yLabel)} →</span>`;
  const drawTabs = () => {
    tabs.innerHTML = '';
    c.options.forEach((opt, i) => {
      const b = document.createElement('button');
      b.className = 'vote-option' + (i === activeOpt ? ' selected' : '');
      b.textContent = `${placed[i] ? '✓ ' : ''}${opt}`;
      b.onclick = () => { activeOpt = i; drawTabs(); };
      tabs.appendChild(b);
    });
  };
  drawTabs();
  target.onclick = (e) => {
    const rect = target.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = 1 - (e.clientY - rect.top) / rect.height;
    placed[activeOpt] = {
      x: +(c.min + fx * (c.max - c.min)).toFixed(2),
      y: +(c.min + fy * (c.max - c.min)).toFixed(2),
    };
    let dot = target.querySelector(`[data-i="${activeOpt}"]`);
    if (!dot) {
      dot = document.createElement('span');
      dot.className = 'pin-dot'; dot.dataset.i = activeOpt;
      target.appendChild(dot);
    }
    dot.style.left = `${fx * 100}%`;
    dot.style.top = `${(1 - fy) * 100}%`;
    drawTabs();
  };
  body.append(tabs, target);
  addSend(body, () => {
    if (placed.every(Boolean)) submit({ points: placed });
    else alert('Coloca todas las opciones en la matriz');
  });
}

function voteGuess(body, c) {
  const inp = document.createElement('input');
  inp.type = 'number'; inp.className = 'input';
  inp.min = c.min; inp.max = c.max;
  inp.placeholder = `Un número entre ${c.min} y ${c.max}`;
  body.appendChild(inp);
  addSend(body, () => inp.value !== '' && submit({ value: +inp.value }));
}

function votePin(body, c) {
  if (!c.image) { body.innerHTML = '<p class="center-note">Este slide no tiene imagen configurada</p>'; return; }
  const box = document.createElement('div');
  box.className = 'pin-box';
  box.innerHTML = `<img src="${esc(c.image)}" alt="">`;
  let pin = null;
  box.onclick = (e) => {
    const rect = box.getBoundingClientRect();
    pin = {
      x: +((e.clientX - rect.left) / rect.width).toFixed(3),
      y: +((e.clientY - rect.top) / rect.height).toFixed(3),
    };
    let dot = box.querySelector('.pin-dot');
    if (!dot) { dot = document.createElement('span'); dot.className = 'pin-dot'; box.appendChild(dot); }
    dot.style.left = `${pin.x * 100}%`;
    dot.style.top = `${pin.y * 100}%`;
  };
  body.appendChild(box);
  addSend(body, () => pin && submit({ pin }));
}

function voteForm(body, c) {
  const inputs = (c.fields || []).map((f) => {
    const w = document.createElement('div');
    w.className = 'field'; w.style.marginBottom = '10px';
    w.innerHTML = `<label>${esc(f)}</label>`;
    const inp = document.createElement('input');
    inp.className = 'input'; inp.maxLength = 200;
    w.appendChild(inp);
    body.appendChild(w);
    return inp;
  });
  addSend(body, () => submit({ values: inputs.map((i) => i.value.trim()) }));
}

function addSend(body, onClick, label = 'Enviar') {
  const b = document.createElement('button');
  b.className = 'btn';
  b.style.cssText = 'width:100%;margin-top:12px';
  b.textContent = label;
  b.onclick = onClick;
  body.appendChild(b);
}
