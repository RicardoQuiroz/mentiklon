// Historial (versión Supabase): sesiones pasadas y resultados agregados.
import { TYPES } from './types.js';
import { aggregate } from './aggregate.js';
import { getPresentation, listSessions, getAllSessionData, esc, qs, PALETTE } from './supa.js';
import { requireOwner, signOut } from './auth.js';
import { initChrome } from './ui.js';
import { mediaHTML } from './media.js';

initChrome({ onSignOut: signOut });
await requireOwner();

// Colores de los gráficos según modo claro/oscuro
function chartColors() {
  const cs = getComputedStyle(document.documentElement);
  Chart.defaults.color = cs.getPropertyValue('--muted').trim();
  Chart.defaults.borderColor = cs.getPropertyValue('--border').trim();
}
let lastSession = null;
window.addEventListener('themechange', () => { if (lastSession) showResults(lastSession); });

const presId = qs('id');
const $ = (id) => document.getElementById(id);
const fmt = (d) => new Date(d).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
let charts = [];

async function load() {
  const pres = await getPresentation(presId);
  $('presTitle').textContent = pres.name;
  $('editLink').href = `edit.html?id=${presId}`;

  const sessions = await listSessions(presId);
  $('empty').hidden = sessions.length > 0;
  $('sesTable').hidden = sessions.length === 0;

  const tbody = $('sesTable').querySelector('tbody');
  tbody.innerHTML = '';
  for (const s of sessions) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><b>${esc(s.code)}</b></td>
      <td>${fmt(s.started_at)}</td>
      <td>${s.status === 'live' ? '🟢 En vivo' : '⚪ Finalizada'}</td>
      <td>${s.participant_count}</td>
      <td>${s.response_count}</td>
      <td><button class="btn small">Ver resultados</button></td>`;
    tr.querySelector('button').onclick = () => showResults(s.id);
    tbody.appendChild(tr);
  }
  if (sessions.length) showResults(sessions[0].id);
}

async function showResults(sessionId) {
  lastSession = sessionId;
  chartColors();
  const { session, slides, participants, responses } = await getAllSessionData(sessionId);
  const wrap = $('results');
  charts.forEach((c) => c.destroy());
  charts = [];
  wrap.innerHTML = `<h2>Resultados — código ${esc(session.code)}
    <span class="badge">${participants.length} participantes</span></h2>`;

  const bySlide = {};
  for (const r of responses) (bySlide[r.slide_id] ||= []).push(r);

  slides.forEach((slide, idx) => {
    const rs = bySlide[slide.id] || [];
    const results = aggregate(slide, rs, participants);
    const t = TYPES[slide.type] || { icon: '❔', label: slide.type };
    const block = document.createElement('div');
    block.className = 'result-block';
    block.innerHTML = `<h3>${idx + 1}. ${t.icon} ${esc(slide.config.question || t.label)}
      <span class="badge">${rs.length} respuestas</span></h3>
      ${slide.config.media ? `<div class="q-media">${mediaHTML(slide.config.media, 'option')}</div>` : ''}
      <div class="rbody"></div>`;
    wrap.appendChild(block);
    renderStatic(block.querySelector('.rbody'), results);
  });
}

// Renderizado estático de resultados
function renderStatic(el, r) {
  if (!r || r.total === 0) { el.innerHTML = '<p class="center-note">Sin respuestas</p>'; return; }
  const mkCanvas = () => {
    el.innerHTML = '<div style="height:260px"><canvas></canvas></div>';
    return el.querySelector('canvas');
  };
  const bar = (labels, data, colors, horizontal = false) => {
    charts.push(new Chart(mkCanvas(), {
      type: 'bar',
      data: { labels, datasets: [{ data, backgroundColor: colors }] },
      options: {
        indexAxis: horizontal ? 'y' : 'x',
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { [horizontal ? 'x' : 'y']: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    }));
  };
  const colors = (n) => Array.from({ length: n }, (_, i) => PALETTE[i % PALETTE.length]);

  switch (r.kind) {
    case 'choice':
      if (r.chart === 'donut' || r.chart === 'pie') {
        charts.push(new Chart(mkCanvas(), {
          type: r.chart === 'donut' ? 'doughnut' : 'pie',
          data: { labels: r.options, datasets: [{ data: r.counts, backgroundColor: colors(r.options.length) }] },
          options: { responsive: true, maintainAspectRatio: false },
        }));
      } else bar(r.options, r.counts, colors(r.options.length));
      break;
    case 'quiz_select':
      bar(r.options.map((o, i) => (i === r.correct ? `✔ ${o}` : o)), r.counts,
        r.options.map((_, i) => (i === r.correct ? '#2e9e5b' : '#c6cbe0')));
      break;
    case 'points100':
      bar(r.options, r.averages, colors(r.options.length), true);
      break;
    case 'guess':
      bar(r.histogram.map((b) => `${b.from}–${b.to}`), r.histogram.map((b) => b.count), '#196cff');
      el.insertAdjacentHTML('beforeend',
        `<p>Promedio: <b>${r.avg ?? '—'}</b>${r.correct !== null ? ` · Correcta: <b>${r.correct}</b>` : ''}</p>`);
      break;
    case 'wordcloud':
      el.innerHTML = `<div class="bubbles">${r.words.map(([w, n]) =>
        `<span class="bubble" style="font-size:${13 + Math.min(n * 4, 26)}px">${esc(w)} <b>${n}</b></span>`).join('')}</div>`;
      break;
    case 'open':
      el.innerHTML = `<div class="bubbles">${r.entries.map((e) =>
        `<div class="bubble">${esc(e.text)}<span class="who">${esc(e.name)}</span></div>`).join('')}</div>`;
      break;
    case 'scales':
      el.innerHTML = r.statements.map((st, i) =>
        `<p>${esc(st)}: <b>${r.averages[i] ?? '—'}</b> (${r.min}–${r.max})</p>`).join('');
      break;
    case 'ranking':
      el.innerHTML = `<ol>${r.ranked.map((it) =>
        `<li>${esc(it.label)} <span style="color:var(--muted)">(pos. media ${it.avg ?? '—'})</span></li>`).join('')}</ol>`;
      break;
    case 'qa':
      el.innerHTML = `<div class="qa-list">${r.questions.map((question) =>
        `<div class="qa-item"><span class="votes">▲ ${question.upvotes}</span>
          <div>${esc(question.text)} <small style="color:var(--muted)">${esc(question.name)}</small></div></div>`).join('')}</div>`;
      break;
    case 'quiz_type':
      el.innerHTML = `<p><span class="badge">${r.nCorrect}/${r.total} correctas</span></p>
        <div class="bubbles">${r.answers.map((a) =>
          `<div class="bubble" style="border:2px solid ${a.correct ? 'var(--ok)' : 'var(--accent)'}">${esc(a.text)}<span class="who">${esc(a.name)}</span></div>`).join('')}</div>`;
      break;
    case 'leaderboard':
      el.innerHTML = `<div class="board">${r.board.map((p) =>
        `<div class="row ${p.rank <= 3 ? 'top' + p.rank : ''}"><b>${p.rank}º</b><span>${esc(p.name)}</span><span class="pts">${p.score}</span></div>`).join('')}</div>`;
      break;
    case 'grid2x2':
      el.innerHTML = `<table class="history-table"><thead><tr><th>Opción</th><th>${esc(r.xLabel)}</th><th>${esc(r.yLabel)}</th></tr></thead>
        <tbody>${r.points.map((p) => `<tr><td>${esc(p.label)}</td><td>${p.x ?? '—'}</td><td>${p.y ?? '—'}</td></tr>`).join('')}</tbody></table>`;
      break;
    case 'pin':
      el.innerHTML = r.image
        ? `<div class="pin-box"><img src="${esc(r.image)}">${r.pins.map((p) =>
            `<span class="pin-dot" style="left:${p.x * 100}%;top:${p.y * 100}%"></span>`).join('')}</div>`
        : `<p>${r.pins.length} pins registrados</p>`;
      break;
    case 'form':
      el.innerHTML = `<table class="history-table"><thead><tr><th>Participante</th>${r.fields.map((f) => `<th>${esc(f)}</th>`).join('')}</tr></thead>
        <tbody>${r.submissions.map((s) => `<tr><td>${esc(s.name)}</td>${r.fields.map((_, i) => `<td>${esc(s.values[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      break;
    default:
      el.innerHTML = `<pre>${esc(JSON.stringify(r, null, 2))}</pre>`;
  }
}

load();
