// Vista del presentador: código + QR, navegación y resultados en vivo.
const sessionId = location.pathname.split('/').pop();
const socket = io();

let slides = [];
let index = 0;
let session = null;
let chart = null;          // instancia Chart.js activa
let countdownInt = null;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const PALETTE = ['#196cff', '#ff5c74', '#ffc94d', '#2ec5a5', '#9b6cff', '#ff9350', '#37b6ff', '#7bd44d'];

// ── Conexión ───────────────────────────────────────────────────────
socket.emit('presenter:join', { sessionId }, (res) => {
  if (res.error) { $('question').textContent = res.error; return; }
  session = res.session;
  slides = res.slides;
  index = session.current_slide;
  $('pCount').textContent = res.participants;

  $('code').textContent = session.code.replace(/(\d{3})(\d{3})/, '$1 $2');
  const joinUrl = `${location.origin}/join`;
  $('joinUrl').textContent = joinUrl.replace(/^https?:\/\//, '');
  new QRCode($('qrbox'), { text: `${joinUrl}/${session.code}`, width: 74, height: 74 });

  showSlide(res.results);
});

socket.on('results:update', ({ slideId, results }) => {
  if (slides[index]?.id === slideId) renderResults(results);
});
socket.on('participants:update', ({ count }) => { $('pCount').textContent = count; });
socket.on('question:started', ({ timeLimit }) => startCountdown(timeLimit));

// ── Navegación ─────────────────────────────────────────────────────
$('prevBtn').onclick = () => go(index - 1);
$('nextBtn').onclick = () => go(index + 1);
document.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') go(index + 1);
  if (e.key === 'ArrowLeft') go(index - 1);
});

function go(i) {
  if (i < 0 || i >= slides.length) return;
  index = i;
  stopCountdown();
  socket.emit('presenter:slide', { index }, (res) => showSlide(res.results));
}

$('endBtn').onclick = () => {
  if (!confirm('¿Finalizar la sesión? Los resultados quedarán en el historial.')) return;
  socket.emit('presenter:end', {}, () => {
    location.href = `/history/${slides[0]?.presentation_id || ''}`;
  });
};

$('startBtn').onclick = () => {
  const s = slides[index];
  socket.emit('presenter:start-question', { slideId: s.id, timeLimit: s.config.timeLimit ?? 30 });
};

function startCountdown(timeLimit) {
  stopCountdown();
  let left = timeLimit;
  $('timer').textContent = `⏱ ${left}s`;
  countdownInt = setInterval(() => {
    left--;
    $('timer').textContent = left > 0 ? `⏱ ${left}s` : '⏱ ¡Tiempo!';
    if (left <= 0) stopCountdown(true);
  }, 1000);
}
function stopCountdown(keepText) {
  clearInterval(countdownInt);
  countdownInt = null;
  if (!keepText) $('timer').textContent = '';
}

// ── Render del slide actual ────────────────────────────────────────
function showSlide(results) {
  const s = slides[index];
  if (!s) return;
  $('slidePos').textContent = `${index + 1} / ${slides.length}`;
  $('question').textContent = s.config.question || '';
  $('startBtn').hidden = !['quiz_select', 'quiz_type'].includes(s.type);
  renderResults(results);
}

function destroyChart() {
  if (chart) { chart.destroy(); chart = null; }
}

function canvasIn(body) {
  body.innerHTML = '<canvas></canvas>';
  return body.querySelector('canvas');
}

function renderResults(r) {
  const body = $('body');
  destroyChart();
  const s = slides[index];
  if (!s) return;
  if (!r || (r.total === 0 && s.type !== 'leaderboard')) {
    body.innerHTML = '<p class="center-note">Esperando respuestas… 📲</p>';
    return;
  }

  switch (r.kind) {
    case 'choice': return renderChoice(body, r);
    case 'wordcloud': return renderWordcloud(body, r);
    case 'open': return renderOpen(body, r);
    case 'scales': return renderScales(body, r);
    case 'ranking': return renderRanking(body, r);
    case 'qa': return renderQA(body, r);
    case 'quiz_select': return renderQuizSelect(body, r);
    case 'quiz_type': return renderQuizType(body, r);
    case 'leaderboard': return renderLeaderboard(body, r);
    case 'points100': return renderPoints100(body, r);
    case 'grid2x2': return renderGrid(body, r);
    case 'guess': return renderGuess(body, r);
    case 'pin': return renderPin(body, r);
    case 'form': return renderForm(body, r);
    default: body.innerHTML = '<p class="center-note">Tipo no soportado</p>';
  }
}

// ── Opción múltiple: barras | dona | pastel | puntos ───────────────
function renderChoice(body, r) {
  const colors = r.options.map((_, i) => PALETTE[i % PALETTE.length]);
  if (r.chart === 'dots') {
    // matriz de puntos por opción
    body.innerHTML = r.options.map((opt, i) => `
      <div style="margin-bottom:14px">
        <b>${esc(opt)}</b> · ${r.counts[i]}
        <div>${'<span style="display:inline-block;width:14px;height:14px;border-radius:50%;margin:2px;background:' + colors[i] + '"></span>'.repeat(r.counts[i])}</div>
      </div>`).join('');
    return;
  }
  const canvas = canvasIn(body);
  const type = r.chart === 'bars' ? 'bar' : r.chart === 'donut' ? 'doughnut' : 'pie';
  chart = new Chart(canvas, {
    type,
    data: {
      labels: r.options,
      datasets: [{ data: r.counts, backgroundColor: colors }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      animation: { duration: 350 },
      plugins: { legend: { display: type !== 'bar' } },
      scales: type === 'bar' ? { y: { beginAtZero: true, ticks: { precision: 0 } } } : {},
    },
  });
}

// ── Nube de palabras ───────────────────────────────────────────────
function renderWordcloud(body, r) {
  body.innerHTML = '<canvas style="width:100%;height:100%"></canvas>';
  const canvas = body.querySelector('canvas');
  canvas.width = body.clientWidth || 800;
  canvas.height = body.clientHeight || 400;
  const max = r.words[0]?.[1] || 1;
  WordCloud(canvas, {
    list: r.words,
    gridSize: 12,
    weightFactor: (n) => 14 + (n / max) * 58,
    color: () => PALETTE[Math.floor(Math.random() * PALETTE.length)],
    backgroundColor: 'transparent',
    rotateRatio: 0.2,
  });
}

// ── Respuesta abierta ──────────────────────────────────────────────
function renderOpen(body, r) {
  const bubble = (e) => `<div class="bubble">${esc(e.text)}<span class="who">${esc(e.name)}</span></div>`;
  if (r.layout === 'onebyone') {
    let i = r.entries.length - 1;
    const draw = () => {
      body.innerHTML = `<div class="onebyone">${bubble(r.entries[i])}</div>
        <p class="center-note">${i + 1} / ${r.entries.length} — usa ↑ ↓ para navegar</p>`;
    };
    document.onkeyup = (e) => {
      if (e.key === 'ArrowUp') { i = Math.min(r.entries.length - 1, i + 1); draw(); }
      if (e.key === 'ArrowDown') { i = Math.max(0, i - 1); draw(); }
    };
    draw();
    return;
  }
  body.innerHTML = `<div class="${r.layout === 'grid' ? 'grid-flow' : 'bubbles'}">
    ${r.entries.map(bubble).join('')}</div>`;
}

// ── Escalas ────────────────────────────────────────────────────────
function renderScales(body, r) {
  if (r.display === 'spider' && r.statements.length >= 3) {
    const canvas = canvasIn(body);
    chart = new Chart(canvas, {
      type: 'radar',
      data: {
        labels: r.statements,
        datasets: [{
          label: 'Promedio', data: r.averages,
          backgroundColor: 'rgba(25,108,255,.25)', borderColor: '#196cff',
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { r: { min: r.min, max: r.max } },
      },
    });
    return;
  }
  body.innerHTML = r.statements.map((st, i) => {
    const avg = r.averages[i];
    const pct = avg === null ? 0 : ((avg - r.min) / (r.max - r.min)) * 100;
    return `<div class="slider-row" style="max-width:640px">
      <div class="lbl"><span>${esc(st)}</span><b>${avg ?? '—'}</b></div>
      <div style="background:#eceef4;border-radius:8px;height:14px;position:relative">
        <div style="position:absolute;left:0;top:0;height:100%;width:${pct}%;background:var(--brand);border-radius:8px;transition:width .3s"></div>
      </div>
      <div class="lbl" style="color:var(--muted)"><span>${r.min}</span><span>${r.max}</span></div>
    </div>`;
  }).join('');
}

// ── Ranking ────────────────────────────────────────────────────────
function renderRanking(body, r) {
  body.innerHTML = `<div class="rank-list">${r.ranked.map((it, i) => `
    <div class="rank-item"><span class="pos">${i + 1}º</span>
      <span>${esc(it.label)}</span>
      <span style="margin-left:auto;color:var(--muted)">pos. media ${it.avg ?? '—'}</span>
    </div>`).join('')}</div>`;
}

// ── Q&A ────────────────────────────────────────────────────────────
function renderQA(body, r) {
  body.innerHTML = `<div class="qa-list">${r.questions.map((question) => `
    <div class="qa-item"><span class="votes">▲ ${question.upvotes}</span>
      <div>${esc(question.text)}<span class="who" style="display:block;font-size:11px;color:var(--muted)">${esc(question.name)}</span></div>
    </div>`).join('') || '<p class="center-note">Aún no hay preguntas</p>'}</div>`;
}

// ── Quiz ───────────────────────────────────────────────────────────
function renderQuizSelect(body, r) {
  const canvas = canvasIn(body);
  chart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: r.options.map((o, i) => (i === r.correct ? `✔ ${o}` : o)),
      datasets: [{
        data: r.counts,
        backgroundColor: r.options.map((_, i) => (i === r.correct ? '#2e9e5b' : '#c6cbe0')),
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
    },
  });
}

function renderQuizType(body, r) {
  body.innerHTML = `
    <p><span class="badge">${r.nCorrect} / ${r.total} correctas</span>
      &nbsp; Respuestas aceptadas: ${r.accepted.map(esc).join(', ')}</p>
    <div class="bubbles">${r.answers.map((a) => `
      <div class="bubble" style="border:2px solid ${a.correct ? 'var(--ok)' : 'var(--accent)'}">
        ${esc(a.text)}<span class="who">${esc(a.name)}</span></div>`).join('')}</div>`;
}

function renderLeaderboard(body, r) {
  body.innerHTML = `<div class="board">${r.board.map((p) => `
    <div class="row ${p.rank <= 3 ? 'top' + p.rank : ''}">
      <b>${p.rank}º</b><span>${esc(p.name)}</span><span class="pts">${p.score}</span>
    </div>`).join('') || '<p class="center-note">Sin puntuaciones todavía</p>'}</div>`;
}

// ── 100 puntos ─────────────────────────────────────────────────────
function renderPoints100(body, r) {
  const canvas = canvasIn(body);
  chart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: r.options,
      datasets: [{ data: r.averages, backgroundColor: r.options.map((_, i) => PALETTE[i % PALETTE.length]) }],
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, title: { display: true, text: 'Promedio de puntos asignados' } },
      scales: { x: { beginAtZero: true, max: 100 } },
    },
  });
}

// ── Matriz 2x2 ─────────────────────────────────────────────────────
function renderGrid(body, r) {
  const canvas = canvasIn(body);
  chart = new Chart(canvas, {
    type: 'scatter',
    data: {
      datasets: r.points.filter((p) => p.x !== null).map((p, i) => ({
        label: p.label, data: [{ x: p.x, y: p.y }],
        backgroundColor: PALETTE[i % PALETTE.length], pointRadius: 10,
      })),
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { min: r.min, max: r.max, title: { display: true, text: r.xLabel } },
        y: { min: r.min, max: r.max, title: { display: true, text: r.yLabel } },
      },
    },
  });
}

// ── Adivina el número ──────────────────────────────────────────────
function renderGuess(body, r) {
  const canvas = canvasIn(body);
  chart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: r.histogram.map((b) => `${b.from}–${b.to}`),
      datasets: [{ data: r.histogram.map((b) => b.count), backgroundColor: '#196cff' }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        title: {
          display: true,
          text: `Promedio: ${r.avg ?? '—'}${r.correct !== null ? ` · Respuesta correcta: ${r.correct}` : ''}`,
        },
      },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
    },
  });
}

// ── Pin en la imagen ───────────────────────────────────────────────
function renderPin(body, r) {
  if (!r.image) { body.innerHTML = '<p class="center-note">Configura la URL de la imagen en el editor</p>'; return; }
  body.innerHTML = `<div class="pin-box"><img src="${esc(r.image)}" alt="">
    ${r.pins.map((p) => `<span class="pin-dot" style="left:${p.x * 100}%;top:${p.y * 100}%"></span>`).join('')}
  </div>`;
}

// ── Formulario ─────────────────────────────────────────────────────
function renderForm(body, r) {
  body.innerHTML = `<table class="history-table"><thead><tr>
      <th>Participante</th>${r.fields.map((f) => `<th>${esc(f)}</th>`).join('')}
    </tr></thead><tbody>
    ${r.submissions.map((sub) => `<tr><td>${esc(sub.name)}</td>
      ${r.fields.map((_, i) => `<td>${esc(sub.values[i] ?? '')}</td>`).join('')}</tr>`).join('')}
    </tbody></table>`;
}

socket.on('slide:changed', () => { /* el presentador es quien cambia; ignorar eco */ });
