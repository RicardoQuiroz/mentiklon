// Vista del participante: unirse con código y votar cada tipo de slide.
const socket = io();
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

let state = {
  token: sessionStorage.getItem('menti_token') || null,
  slide: null, index: 0, total: 0, score: 0,
};
let countdownInt = null;

// Si la URL trae el código (/join/123456), autocompleta
const urlCode = location.pathname.split('/')[2];
if (urlCode) $('code').value = urlCode;

$('joinBtn').onclick = join;
$('code').addEventListener('keyup', (e) => e.key === 'Enter' && join());

function join() {
  const code = $('code').value.replace(/\D/g, '');
  if (code.length !== 6) { $('joinErr').textContent = 'El código tiene 6 dígitos'; return; }
  socket.emit('participant:join',
    { code, name: $('name').value.trim() || 'Anónimo', token: state.token },
    (res) => {
      if (res.error) { $('joinErr').textContent = res.error; return; }
      state.token = res.token;
      sessionStorage.setItem('menti_token', res.token);
      $('joinCard').hidden = true;
      $('voteCard').hidden = false;
      setSlide(res.slide, res.index, res.total, res.answered, res.results);
    });
}

socket.on('slide:changed', ({ index, slide, results }) => {
  stopCountdown();
  setSlide(slide, index, state.total, false, results);
});
socket.on('question:started', ({ slideId, timeLimit }) => {
  if (state.slide?.id === slideId) startCountdown(timeLimit);
});
socket.on('session:ended', () => {
  $('questionP').textContent = 'La sesión ha finalizado';
  $('voteBody').innerHTML = '<p class="sent-note">¡Gracias por participar! 🎉</p>';
});
// Q&A: refresca la lista de preguntas para poder votar las nuevas
socket.on('results:update', ({ slideId, results }) => {
  if (state.slide?.id === slideId && state.slide.type === 'qa') renderQAList(results);
});

function setSlide(slide, index, total, answered, results) {
  state.slide = slide; state.index = index;
  if (total) state.total = total;
  $('pos').textContent = state.total ? `${index + 1} / ${state.total}` : '';
  $('timerP').textContent = '';
  if (!slide) { $('questionP').textContent = 'Espera a que empiece…'; $('voteBody').innerHTML = ''; return; }
  $('questionP').textContent = slide.config.question || '';
  if (answered) return sent();
  renderVote(slide, results);
}

function submit(payload, after) {
  socket.emit('participant:submit', { slideId: state.slide.id, payload }, (res) => {
    if (res.error) return alert(res.error);
    if (typeof res.earned === 'number') {
      state.score += res.earned;
      $('scoreP').textContent = `⭐ ${state.score}`;
      after ? after(res) : sentQuiz(res.earned);
    } else {
      after ? after(res) : sent();
    }
  });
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

function optionButtons(body, options, { multiple, onDone, doneLabel = 'Enviar' }) {
  const wrap = document.createElement('div');
  wrap.className = 'vote-options';
  const selected = new Set();
  options.forEach((opt, i) => {
    const b = document.createElement('button');
    b.className = 'vote-option';
    b.textContent = opt;
    b.onclick = () => {
      if (multiple) {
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
  const send = document.createElement('button');
  send.className = 'btn';
  send.style.cssText = 'width:100%;margin-top:12px';
  send.textContent = doneLabel;
  send.onclick = () => { if (selected.size) onDone([...selected]); };
  body.append(wrap, send);
}

function voteChoice(body, c) {
  optionButtons(body, c.options, {
    multiple: c.multiple,
    onDone: (sel) => submit({ selected: c.multiple ? sel : sel[0] }),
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
      row.innerHTML = `<b>${pos + 1}º</b><span>${esc(c.items[itemIdx])}</span>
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

function renderQAList(results) {
  const list = document.getElementById('qaVoteList');
  if (!list) return;
  const voted = new Set(JSON.parse(sessionStorage.getItem('menti_qa_votes') || '[]'));
  list.innerHTML = '';
  for (const question of results.questions || []) {
    const b = document.createElement('button');
    b.className = 'vote-option' + (voted.has(question.id) ? ' selected' : '');
    b.innerHTML = `▲ ${question.upvotes} &nbsp; ${esc(question.text)}`;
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
  c.options.forEach((opt, i) => {
    const b = document.createElement('button');
    b.className = 'vote-option';
    b.textContent = opt;
    b.onclick = () => {
      wrap.querySelectorAll('button').forEach((x) => (x.disabled = true));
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
  const update = () => {
    const used = points.reduce((a, b) => a + b, 0);
    left.textContent = `Te quedan ${100 - used} puntos`;
    send.disabled = used !== 100;
  };
  c.options.forEach((opt, i) => {
    const row = document.createElement('div');
    row.className = 'slider-row';
    row.innerHTML = `<div class="lbl"><span>${esc(opt)}</span><b>0</b></div>`;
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
  const send = document.createElement('button');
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
    const fy = 1 - (e.clientY - rect.top) / rect.height; // y hacia arriba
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
