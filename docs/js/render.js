// Renderizado de slides compartido por el presentador y la vista previa
// del editor: tema visual (fondo, texto, letra), pregunta con su medio y
// visualización de resultados (Chart.js, nube de palabras, etc.).
import { aggregate } from './aggregate.js';
import { mediaHTML } from './media.js';
import { esc, PALETTE } from './supa.js';

// ── Tema de la presentación ────────────────────────────────────────
export const FONTS = [
  ['system', 'Sistema (Segoe UI)', null],
  ['Inter', 'Inter', 'Inter:wght@400;600;800'],
  ['Poppins', 'Poppins', 'Poppins:wght@400;600;800'],
  ['Montserrat', 'Montserrat', 'Montserrat:wght@400;600;800'],
  ['Nunito', 'Nunito', 'Nunito:wght@400;700;900'],
  ['Roboto Slab', 'Roboto Slab', 'Roboto+Slab:wght@400;700'],
  ['Merriweather', 'Merriweather', 'Merriweather:wght@400;700'],
  ['Lora', 'Lora', 'Lora:wght@400;700'],
  ['Playfair Display', 'Playfair Display', 'Playfair+Display:wght@400;700;900'],
  ['Comic Neue', 'Comic Neue', 'Comic+Neue:wght@400;700'],
  ['Space Mono', 'Space Mono', 'Space+Mono:wght@400;700'],
];

export const DEFAULT_THEME = {
  bg: '#ffffff', text: '#1f2333', accent: '#196cff',
  font: 'system', size: 36, bgImage: '',
};

export const THEME_PRESETS = [
  { name: 'Claro', bg: '#ffffff', text: '#1f2333', accent: '#196cff' },
  { name: 'Oscuro', bg: '#14161f', text: '#f2f3f7', accent: '#8b93ff' },
  { name: 'Mentiklon', bg: '#6b6bd6', text: '#ffffff', accent: '#ffd166' },
  { name: 'Océano', bg: '#0b3d5c', text: '#e6f4ff', accent: '#3fd0ff' },
  { name: 'Pizarra', bg: '#263a33', text: '#f3f1e7', accent: '#f2c14e' },
  { name: 'Papel', bg: '#fbf6ec', text: '#3b2f2f', accent: '#c2572c' },
  { name: 'Coral', bg: '#ff6f61', text: '#ffffff', accent: '#2b2d42' },
];

export const themeOf = (pres) => ({ ...DEFAULT_THEME, ...(pres?.theme || {}) });

const loadedFonts = new Set();
function loadFont(font) {
  const f = FONTS.find(([k]) => k === font);
  if (!f || !f[2] || loadedFonts.has(font)) return;
  loadedFonts.add(font);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${f[2]}&display=swap`;
  document.head.appendChild(link);
}

export function fontStack(font) {
  return font && font !== 'system'
    ? `'${font}', 'Segoe UI', system-ui, sans-serif`
    : `'Segoe UI', system-ui, -apple-system, sans-serif`;
}

// Aplica el tema a un elemento contenedor (clase .themed). scale reduce
// el tamaño del título para la vista previa.
// followDark: si la presentación usa el tema claro por defecto y la app
// está en modo oscuro, se muestra con el tema "Oscuro" (sin guardarlo).
const isDark = () => document.documentElement.dataset.theme === 'dark';
function darkened(t) {
  const plain = !t.bgImage && t.bg.toLowerCase() === DEFAULT_THEME.bg && t.text.toLowerCase() === DEFAULT_THEME.text;
  if (!plain || !isDark()) return t;
  const { bg, text, accent } = THEME_PRESETS[1];
  return { ...t, bg, text, accent: t.accent.toLowerCase() === DEFAULT_THEME.accent ? accent : t.accent };
}

export function applyTheme(el, theme, { scale = 1, followDark = false } = {}) {
  let t = { ...DEFAULT_THEME, ...theme };
  if (followDark) t = darkened(t);
  loadFont(t.font);
  el.classList.add('themed');
  el.style.setProperty('--s-bg', t.bg);
  el.style.setProperty('--s-text', t.text);
  el.style.setProperty('--s-accent', t.accent);
  el.style.setProperty('--s-font', fontStack(t.font));
  el.style.setProperty('--s-qsize', `${Math.round(t.size * scale)}px`);
  el.style.backgroundImage = t.bgImage ? `url("${String(t.bgImage).replace(/"/g, '%22')}")` : '';
  return t;
}

function hexToRgba(hex, a) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  if (Number.isNaN(n)) return `rgba(127,127,127,${a})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ── Pregunta + medio + resultados ──────────────────────────────────
// parts = { questionEl, mediaEl, bodyEl }
export function renderSlide(parts, slide, results, theme, opts = {}) {
  const t = { ...DEFAULT_THEME, ...theme };
  if (parts.questionEl) parts.questionEl.textContent = slide?.config?.question || '';
  if (parts.mediaEl) {
    const html = slide?.config?.media ? mediaHTML(slide.config.media, 'question') : '';
    // no recrear el reproductor si no cambió (evita cortar un video en curso)
    if (parts.mediaEl.dataset.src !== (slide?.config?.media || '')) {
      parts.mediaEl.innerHTML = html;
      parts.mediaEl.dataset.src = slide?.config?.media || '';
    }
    parts.mediaEl.hidden = !html;
    parts.mediaEl.parentElement?.classList.toggle('has-media', !!html);
  }
  renderResults(parts.bodyEl, slide, results, t, opts);
}

export function destroyCharts(el) {
  if (!window.Chart) return;
  el.querySelectorAll('canvas').forEach((c) => Chart.getChart(c)?.destroy());
}

export function renderResults(body, slide, r, theme = DEFAULT_THEME, opts = {}) {
  destroyCharts(body);
  if (!slide) { body.innerHTML = ''; return; }
  if (!r || (r.total === 0 && slide.type !== 'leaderboard')) {
    body.innerHTML = `<p class="center-note">${opts.waitingText || 'Esperando respuestas… 📲'}</p>`;
    return;
  }
  if (window.Chart) {
    Chart.defaults.color = theme.text;
    Chart.defaults.borderColor = hexToRgba(theme.text, 0.15);
    Chart.defaults.font.family = fontStack(theme.font);
  }
  const ctx = { theme, opts, cfg: slide.config || {} };
  const fn = RENDERERS[r.kind];
  if (fn) fn(body, r, ctx);
  else body.innerHTML = '<p class="center-note">Tipo no soportado</p>';
}

function canvasIn(body) {
  body.innerHTML = '<div class="chart-box"><canvas></canvas></div>';
  return body.querySelector('canvas');
}

// Miniaturas de los medios de cada opción debajo del gráfico
function optionStrip(labels, media) {
  if (!media || !media.some(Boolean)) return '';
  return `<div class="opt-strip">${labels.map((l, i) => (media[i] ? `
    <div class="opt-strip-item">${mediaHTML(media[i], 'option')}<span>${esc(l)}</span></div>` : '')).join('')}</div>`;
}

const RENDERERS = {
  choice(body, r, { theme, cfg }) {
    const colors = r.options.map((_, i) => (i === 0 ? theme.accent : PALETTE[i % PALETTE.length]));
    const strip = optionStrip(r.options, cfg.optionMedia);
    if (r.chart === 'dots') {
      body.innerHTML = `<div class="dots">${r.options.map((opt, i) => `
        <div class="dots-row">${cfg.optionMedia?.[i] ? mediaHTML(cfg.optionMedia[i], 'thumb') : ''}
          <b>${esc(opt)}</b> · ${r.counts[i]}
          <div>${`<span class="dot" style="background:${colors[i]}"></span>`.repeat(r.counts[i])}</div>
        </div>`).join('')}</div>`;
      return;
    }
    const canvas = canvasIn(body);
    body.insertAdjacentHTML('beforeend', strip);
    const type = r.chart === 'bars' ? 'bar' : r.chart === 'donut' ? 'doughnut' : 'pie';
    new Chart(canvas, {
      type,
      data: { labels: r.options, datasets: [{ data: r.counts, backgroundColor: colors, borderColor: theme.bg }] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 350 },
        plugins: { legend: { display: type !== 'bar', position: 'right' } },
        scales: type === 'bar' ? { y: { beginAtZero: true, ticks: { precision: 0 } } } : {},
      },
    });
  },

  wordcloud(body, r, { theme }) {
    body.innerHTML = '<canvas class="cloud"></canvas>';
    const canvas = body.querySelector('canvas');
    canvas.width = body.clientWidth || 800;
    canvas.height = body.clientHeight || 360;
    const max = r.words[0]?.[1] || 1;
    const colors = [theme.accent, ...PALETTE];
    const scale = Math.min(1, (canvas.width || 800) / 800);
    WordCloud(canvas, {
      list: r.words,
      gridSize: Math.max(6, Math.round(12 * scale)),
      weightFactor: (n) => (14 + (n / max) * 58) * scale,
      fontFamily: fontStack(theme.font),
      color: (_w, _wt, _fs, _d, _th, i = 0) => colors[Math.floor(Math.random() * colors.length)],
      backgroundColor: 'transparent',
      rotateRatio: 0.2,
    });
  },

  open(body, r, { opts }) {
    const bubble = (e) => `<div class="bubble">${esc(e.text)}<span class="who">${esc(e.name)}</span></div>`;
    if (r.layout === 'onebyone') {
      let i = r.entries.length - 1;
      const draw = () => {
        body.innerHTML = `<div class="onebyone">${bubble(r.entries[i])}</div>
          <p class="center-note small">${i + 1} / ${r.entries.length}${opts.interactive ? ' — usa ↑ ↓ para navegar' : ''}</p>`;
      };
      if (opts.interactive) {
        document.onkeyup = (e) => {
          if (e.key === 'ArrowUp') { i = Math.min(r.entries.length - 1, i + 1); draw(); }
          if (e.key === 'ArrowDown') { i = Math.max(0, i - 1); draw(); }
        };
      }
      draw();
      return;
    }
    body.innerHTML = `<div class="${r.layout === 'grid' ? 'grid-flow' : 'bubbles'}">${r.entries.map(bubble).join('')}</div>`;
  },

  scales(body, r, { theme }) {
    if (r.display === 'spider' && r.statements.length >= 3) {
      const canvas = canvasIn(body);
      new Chart(canvas, {
        type: 'radar',
        data: {
          labels: r.statements,
          datasets: [{ label: 'Promedio', data: r.averages, backgroundColor: hexToRgba(theme.accent, 0.25), borderColor: theme.accent }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          scales: { r: { min: r.min, max: r.max, angleLines: { color: hexToRgba(theme.text, 0.2) }, ticks: { backdropColor: 'transparent' } } },
        },
      });
      return;
    }
    if (r.display === 'spider') {
      body.innerHTML = '<p class="center-note small">El gráfico de araña necesita al menos 3 afirmaciones</p>';
      return;
    }
    body.innerHTML = r.statements.map((st, i) => {
      const avg = r.averages[i];
      const pct = avg === null ? 0 : ((avg - r.min) / (r.max - r.min || 1)) * 100;
      return `<div class="slider-row scale-row">
        <div class="lbl"><span>${esc(st)}</span><b>${avg ?? '—'}</b></div>
        <div class="scale-track"><div class="scale-fill" style="width:${pct}%"></div></div>
        <div class="lbl muted"><span>${r.min}</span><span>${r.max}</span></div>
      </div>`;
    }).join('');
  },

  ranking(body, r, { cfg }) {
    const media = cfg.itemMedia || [];
    body.innerHTML = `<div class="rank-list">${r.ranked.map((it, i) => `
      <div class="rank-item"><span class="pos">${i + 1}º</span>
        ${media[it.index] ? mediaHTML(media[it.index], 'thumb') : ''}
        <span>${esc(it.label)}</span>
        <span class="muted" style="margin-left:auto">pos. media ${it.avg ?? '—'}</span>
      </div>`).join('')}</div>`;
  },

  qa(body, r) {
    body.innerHTML = `<div class="qa-list">${r.questions.map((q) => `
      <div class="qa-item"><span class="votes">▲ ${q.upvotes}</span>
        <div>${esc(q.text)}<span class="who">${esc(q.name)}</span></div>
      </div>`).join('') || '<p class="center-note">Aún no hay preguntas</p>'}</div>`;
  },

  quiz_select(body, r, { theme, cfg }) {
    const canvas = canvasIn(body);
    body.insertAdjacentHTML('beforeend', optionStrip(r.options, cfg.optionMedia));
    new Chart(canvas, {
      type: 'bar',
      data: {
        labels: r.options.map((o, i) => (i === r.correct ? `✔ ${o}` : o)),
        datasets: [{ data: r.counts, backgroundColor: r.options.map((_, i) => (i === r.correct ? '#2e9e5b' : hexToRgba(theme.text, 0.3))) }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  },

  quiz_type(body, r) {
    body.innerHTML = `
      <p><span class="badge">${r.nCorrect} / ${r.total} correctas</span>
        &nbsp; Respuestas aceptadas: ${r.accepted.map(esc).join(', ')}</p>
      <div class="bubbles">${r.answers.map((a) => `
        <div class="bubble" style="border:2px solid ${a.correct ? 'var(--ok)' : 'var(--accent)'}">
          ${esc(a.text)}<span class="who">${esc(a.name)}</span></div>`).join('')}</div>`;
  },

  leaderboard(body, r) {
    body.innerHTML = `<div class="board">${r.board.map((p) => `
      <div class="row ${p.rank <= 3 ? 'top' + p.rank : ''}">
        <b>${p.rank}º</b><span>${esc(p.name)}</span><span class="pts">${p.score}</span>
      </div>`).join('') || '<p class="center-note">Sin puntuaciones todavía</p>'}</div>`;
  },

  points100(body, r, { theme, cfg }) {
    const canvas = canvasIn(body);
    body.insertAdjacentHTML('beforeend', optionStrip(r.options, cfg.optionMedia));
    new Chart(canvas, {
      type: 'bar',
      data: {
        labels: r.options,
        datasets: [{ data: r.averages, backgroundColor: r.options.map((_, i) => (i === 0 ? theme.accent : PALETTE[i % PALETTE.length])) }],
      },
      options: {
        indexAxis: 'y', responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, title: { display: true, text: 'Promedio de puntos asignados' } },
        scales: { x: { beginAtZero: true, max: 100 } },
      },
    });
  },

  grid2x2(body, r) {
    const canvas = canvasIn(body);
    new Chart(canvas, {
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
  },

  guess(body, r, { theme }) {
    const canvas = canvasIn(body);
    new Chart(canvas, {
      type: 'bar',
      data: {
        labels: r.histogram.map((b) => `${b.from}–${b.to}`),
        datasets: [{ data: r.histogram.map((b) => b.count), backgroundColor: theme.accent }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          title: { display: true, text: `Promedio: ${r.avg ?? '—'}${r.correct !== null ? ` · Respuesta correcta: ${r.correct}` : ''}` },
        },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  },

  pin(body, r) {
    if (!r.image) { body.innerHTML = '<p class="center-note">Configura la imagen en el editor</p>'; return; }
    body.innerHTML = `<div class="pin-box"><img src="${esc(r.image)}" alt="">
      ${r.pins.map((p) => `<span class="pin-dot" style="left:${p.x * 100}%;top:${p.y * 100}%"></span>`).join('')}
    </div>`;
  },

  form(body, r) {
    body.innerHTML = `<table class="history-table"><thead><tr>
        <th>Participante</th>${r.fields.map((f) => `<th>${esc(f)}</th>`).join('')}
      </tr></thead><tbody>
      ${r.submissions.map((sub) => `<tr><td>${esc(sub.name)}</td>
        ${r.fields.map((_, i) => `<td>${esc(sub.values[i] ?? '')}</td>`).join('')}</tr>`).join('')}
      </tbody></table>`;
  },
};

// ── Datos de ejemplo para la vista previa del editor ───────────────
const NAMES = ['Ana', 'Luis', 'Marta', 'Diego', 'Sofía', 'Pablo', 'Lucía', 'Javier'];
const WEIGHTS = [6, 9, 4, 7, 3, 8, 5, 2];

export function sampleResults(slide) {
  const c = slide.config || {};
  const responses = [];
  let id = 1;
  const push = (payload, n = 0) => responses.push({
    id: id++, payload, participant_name: NAMES[n % NAMES.length], created_at: new Date().toISOString(),
  });
  const participants = NAMES.map((name, i) => ({ id: i + 1, name, score: 1000 - i * 115 }));

  switch (slide.type) {
    case 'choice':
      (c.options || []).forEach((_, i) => { for (let k = 0; k < WEIGHTS[i % 8]; k++) push({ selected: c.multiple ? [i] : i }, k); });
      break;
    case 'wordcloud':
      [['ideas', 7], ['equipo', 5], ['creativo', 4], ['útil', 6], ['aprender', 3], ['dinámico', 3], ['futuro', 2], ['claro', 2], ['divertido', 4]]
        .forEach(([w, n], i) => { for (let k = 0; k < n; k++) push({ words: [w] }, i); });
      break;
    case 'open':
      ['Me gustó mucho la dinámica', 'Más ejemplos prácticos', 'Sesiones más cortas', '¡Excelente!', 'Quiero profundizar en el tema']
        .forEach((t, i) => push({ text: t }, i));
      break;
    case 'scales':
      for (let k = 0; k < 6; k++) {
        push({ values: (c.statements || []).map((_, i) => {
          const lo = c.min ?? 1, hi = c.max ?? 5;
          return Math.round(lo + ((WEIGHTS[(i + k) % 8] / 9) * (hi - lo)));
        }) }, k);
      }
      break;
    case 'ranking': {
      const n = (c.items || []).length;
      for (let k = 0; k < 5; k++) push({ order: Array.from({ length: n }, (_, i) => (i + (k % 2)) % n) }, k);
      break;
    }
    case 'qa': {
      ['¿Habrá material de apoyo?', '¿Cómo aplico esto en mi trabajo?', '¿Cuándo es la próxima sesión?']
        .forEach((t, i) => push({ kind: 'question', text: t }, i));
      [1, 1, 1, 2].forEach((q, k) => push({ kind: 'upvote', qid: q }, k));
      break;
    }
    case 'quiz_select':
      (c.options || []).forEach((_, i) => {
        const n = i === (c.correct ?? 0) ? 8 : WEIGHTS[(i + 2) % 8] / 2;
        for (let k = 0; k < n; k++) push({ selected: i }, k);
      });
      break;
    case 'quiz_type':
      ['', 'otra respuesta', '', 'no sé'].forEach((t, i) => push({ text: t || (c.answers || ['respuesta'])[0] }, i));
      break;
    case 'points100': {
      const n = (c.options || []).length || 1;
      for (let k = 0; k < 4; k++) {
        const raw = Array.from({ length: n }, (_, i) => WEIGHTS[(i + k) % 8]);
        const sum = raw.reduce((a, b) => a + b, 0);
        push({ points: raw.map((v) => Math.round((v / sum) * 100)) }, k);
      }
      break;
    }
    case 'grid2x2': {
      const lo = c.min ?? 0, hi = c.max ?? 10;
      for (let k = 0; k < 3; k++) {
        push({ points: (c.options || []).map((_, i) => ({
          x: lo + ((WEIGHTS[(i * 3 + k) % 8] / 9) * (hi - lo)),
          y: lo + ((WEIGHTS[(i * 5 + k + 1) % 8] / 9) * (hi - lo)),
        })) }, k);
      }
      break;
    }
    case 'guess': {
      const target = Number(c.correct ?? 50), span = Math.max(1, ((c.max ?? 100) - (c.min ?? 0)) / 4);
      [-1, -0.5, -0.2, 0, 0.1, 0.3, 0.6, 1].forEach((f, k) => push({ value: Math.round(target + f * span) }, k));
      break;
    }
    case 'pin':
      [[0.3, 0.4], [0.35, 0.45], [0.6, 0.3], [0.7, 0.7]].forEach(([x, y], k) => push({ pin: { x, y } }, k));
      break;
    case 'form':
      for (let k = 0; k < 3; k++) push({ values: (c.fields || []).map((f) => `${f} de ejemplo`) }, k);
      break;
    default:
      break;
  }
  return aggregate(slide, responses, participants);
}
