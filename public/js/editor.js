// Panel de creación: lista de slides, preview y configuración por tipo.
import { TYPES, TYPE_GROUPS, newSlideConfig } from './types.js';

const presId = location.pathname.split('/').pop();
let pres = null;
let slides = [];
let current = 0;
let saveTimer = null;

const $ = (id) => document.getElementById(id);
const slideList = $('slideList');
const configPanel = $('configPanel');

// ── Carga inicial ───────────────────────────────────────────────────
async function load() {
  pres = await (await fetch(`/api/presentations/${presId}`)).json();
  slides = pres.slides;
  $('presName').value = pres.name;
  $('historyLink').href = `/history/${presId}`;
  render();
}

// ── Guardado (con debounce) ─────────────────────────────────────────
function scheduleSave() {
  $('saveState').textContent = 'Guardando…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCurrent, 500);
}

async function saveCurrent() {
  const s = slides[current];
  if (s) {
    await fetch(`/api/slides/${s.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: s.type, config: s.config }),
    });
  }
  $('saveState').textContent = 'Guardado ✓';
}

$('presName').addEventListener('change', async (e) => {
  await fetch(`/api/presentations/${presId}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: e.target.value }),
  });
});

$('presentBtn').onclick = async () => {
  if (!slides.length) return alert('Agrega al menos un slide');
  const ses = await (await fetch(`/api/presentations/${presId}/sessions`, { method: 'POST' })).json();
  window.open(`/present/${ses.id}`, '_blank');
};

// ── Lista de slides ────────────────────────────────────────────────
function renderSlideList() {
  slideList.innerHTML = '';
  slides.forEach((s, i) => {
    const t = TYPES[s.type];
    const el = document.createElement('div');
    el.className = 'slide-thumb' + (i === current ? ' active' : '');
    el.innerHTML = `<div class="n">${i + 1} · ${t.icon} ${t.label}</div>
      <div class="t"></div><button class="del" title="Borrar">✕</button>`;
    el.querySelector('.t').textContent = s.config.question || '(sin título)';
    el.onclick = () => { current = i; render(); };
    el.querySelector('.del').onclick = async (ev) => {
      ev.stopPropagation();
      if (!confirm('¿Borrar este slide?')) return;
      await fetch(`/api/slides/${s.id}`, { method: 'DELETE' });
      slides.splice(i, 1);
      current = Math.max(0, Math.min(current, slides.length - 1));
      render();
    };
    slideList.appendChild(el);
  });

  const add = document.createElement('button');
  add.className = 'btn secondary';
  add.textContent = '+ Añadir slide';
  add.onclick = addSlide;
  slideList.appendChild(add);
}

async function addSlide() {
  const type = 'choice';
  const created = await (await fetch(`/api/presentations/${presId}/slides`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, config: newSlideConfig(type) }),
  })).json();
  slides.push(created);
  current = slides.length - 1;
  render();
}

// ── Preview ────────────────────────────────────────────────────────
function renderPreview() {
  const s = slides[current];
  if (!s) { $('pvQuestion').textContent = '—'; $('pvBody').textContent = 'Agrega un slide para empezar'; return; }
  const t = TYPES[s.type];
  $('pvQuestion').textContent = s.config.question || '(sin título)';
  const c = s.config;
  let html = `<div style="text-align:center"><div style="font-size:52px">${t.icon}</div>
    <div style="margin-top:8px;font-weight:600">${t.label}</div>`;
  if (c.options) html += `<div style="margin-top:10px;color:var(--muted)">${c.options.length} opciones · ${esc(c.chart || '')}</div>`;
  if (c.statements) html += `<div style="margin-top:10px;color:var(--muted)">${c.statements.length} afirmaciones (${c.min}–${c.max})</div>`;
  if (c.items) html += `<div style="margin-top:10px;color:var(--muted)">${c.items.length} elementos</div>`;
  if (c.fields) html += `<div style="margin-top:10px;color:var(--muted)">${c.fields.length} campos</div>`;
  html += '</div>';
  $('pvBody').innerHTML = html;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// ── Panel de configuración ─────────────────────────────────────────
function renderConfig() {
  const s = slides[current];
  configPanel.innerHTML = '';
  if (!s) return;

  // Selector de tipo agrupado
  const typeWrap = document.createElement('div');
  typeWrap.innerHTML = '<h3>Tipo de slide</h3>';
  for (const g of TYPE_GROUPS) {
    const lbl = document.createElement('div');
    lbl.className = 'group-label';
    lbl.textContent = g.group;
    typeWrap.appendChild(lbl);
    const grid = document.createElement('div');
    grid.className = 'type-grid';
    for (const ty of g.types) {
      const b = document.createElement('button');
      b.className = 'type-btn' + (s.type === ty ? ' active' : '');
      b.innerHTML = `<span>${TYPES[ty].icon}</span><span>${esc(TYPES[ty].label)}</span>`;
      b.onclick = () => {
        s.type = ty;
        s.config = { ...newSlideConfig(ty), question: s.config.question };
        scheduleSave(); render();
      };
      grid.appendChild(b);
    }
    typeWrap.appendChild(grid);
  }
  configPanel.appendChild(typeWrap);

  // Campos comunes
  addText('Pregunta / título', s.config.question, (v) => { s.config.question = v; });

  // Campos por tipo
  const c = s.config;
  switch (s.type) {
    case 'choice':
      addList('Opciones', c.options);
      addSelect('Visualización', c.chart,
        [['bars', 'Barras'], ['donut', 'Dona'], ['pie', 'Pastel'], ['dots', 'Puntos']],
        (v) => { c.chart = v; });
      addCheck('Permitir varias respuestas', c.multiple, (v) => { c.multiple = v; });
      break;
    case 'wordcloud':
      addNumber('Palabras por participante', c.entries, 1, 5, (v) => { c.entries = v; });
      break;
    case 'open':
      addSelect('Diseño', c.layout,
        [['bubbles', 'Bocadillos de diálogo'], ['grid', 'Cuadrícula fluida'], ['onebyone', 'Una por una']],
        (v) => { c.layout = v; });
      break;
    case 'scales':
      addList('Afirmaciones', c.statements);
      addNumber('Mínimo', c.min, 0, 9, (v) => { c.min = v; });
      addNumber('Máximo', c.max, 2, 10, (v) => { c.max = v; });
      addSelect('Visualización', c.display,
        [['sliders', 'Líneas de distribución'], ['spider', 'Gráfico de araña']],
        (v) => { c.display = v; });
      break;
    case 'ranking':
      addList('Elementos a ordenar', c.items);
      break;
    case 'qa':
      note('Los participantes envían preguntas y votan las de otros.');
      break;
    case 'quiz_select':
      addList('Opciones', c.options, { radioIndex: c.correct, onRadio: (i) => { c.correct = i; } });
      addNumber('Tiempo límite (segundos)', c.timeLimit, 5, 120, (v) => { c.timeLimit = v; });
      note('Marca con el círculo la respuesta correcta. Los puntos dependen de la rapidez.');
      break;
    case 'quiz_type':
      addList('Respuestas aceptadas', c.answers);
      addNumber('Tiempo límite (segundos)', c.timeLimit, 5, 120, (v) => { c.timeLimit = v; });
      break;
    case 'leaderboard':
      addNumber('Mostrar top', c.top, 3, 25, (v) => { c.top = v; });
      note('Muestra la clasificación acumulada del quiz.');
      break;
    case 'points100':
      addList('Opciones', c.options);
      note('Cada participante reparte 100 puntos entre las opciones.');
      break;
    case 'grid2x2':
      addList('Opciones', c.options);
      addText('Etiqueta eje X', c.xLabel, (v) => { c.xLabel = v; });
      addText('Etiqueta eje Y', c.yLabel, (v) => { c.yLabel = v; });
      break;
    case 'guess':
      addNumber('Respuesta correcta', c.correct, -1e9, 1e9, (v) => { c.correct = v; });
      addNumber('Mínimo', c.min, -1e9, 1e9, (v) => { c.min = v; });
      addNumber('Máximo', c.max, -1e9, 1e9, (v) => { c.max = v; });
      break;
    case 'pin':
      addText('URL de la imagen', c.image, (v) => { c.image = v; });
      note('Pega la URL de una imagen; los participantes marcarán un punto sobre ella.');
      break;
    case 'form':
      addList('Campos del formulario', c.fields);
      break;
  }

  // ── Helpers de campos ────────────────────────────────────────────
  function field(labelText, control) {
    const f = document.createElement('div');
    f.className = 'field';
    const l = document.createElement('label');
    l.textContent = labelText;
    f.append(l, control);
    configPanel.appendChild(f);
    return f;
  }
  function addText(label, val, on) {
    const i = document.createElement('input');
    i.className = 'input'; i.value = val ?? '';
    i.oninput = () => { on(i.value); scheduleSave(); renderPreviewAndList(); };
    field(label, i);
  }
  function addNumber(label, val, min, max, on) {
    const i = document.createElement('input');
    i.type = 'number'; i.className = 'input'; i.value = val ?? ''; i.min = min; i.max = max;
    i.oninput = () => { on(Number(i.value)); scheduleSave(); };
    field(label, i);
  }
  function addCheck(label, val, on) {
    const i = document.createElement('input');
    i.type = 'checkbox'; i.checked = !!val;
    i.onchange = () => { on(i.checked); scheduleSave(); };
    field(label, i);
  }
  function addSelect(label, val, opts, on) {
    const sel = document.createElement('select');
    sel.className = 'input';
    for (const [v, t] of opts) {
      const o = document.createElement('option');
      o.value = v; o.textContent = t; o.selected = v === val;
      sel.appendChild(o);
    }
    sel.onchange = () => { on(sel.value); scheduleSave(); renderPreviewAndList(); };
    field(label, sel);
  }
  // Editor de listas (opciones, afirmaciones, etc.), con radio opcional
  // para marcar la respuesta correcta del quiz.
  function addList(label, arr, { radioIndex, onRadio } = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'list-editor';
    const draw = () => {
      wrap.innerHTML = '';
      arr.forEach((item, i) => {
        const row = document.createElement('div');
        row.className = 'row';
        if (onRadio) {
          const r = document.createElement('input');
          r.type = 'radio'; r.name = 'correct'; r.checked = i === radioIndex;
          r.onchange = () => { radioIndex = i; onRadio(i); scheduleSave(); };
          row.appendChild(r);
        }
        const inp = document.createElement('input');
        inp.className = 'input'; inp.value = item;
        inp.oninput = () => { arr[i] = inp.value; scheduleSave(); renderPreviewAndList(); };
        const del = document.createElement('button');
        del.className = 'btn small secondary'; del.textContent = '✕';
        del.onclick = () => { arr.splice(i, 1); scheduleSave(); draw(); renderPreviewAndList(); };
        row.append(inp, del);
        wrap.appendChild(row);
      });
      const add = document.createElement('button');
      add.className = 'btn small secondary'; add.textContent = '+ Añadir';
      add.onclick = () => { arr.push(''); draw(); };
      wrap.appendChild(add);
    };
    draw();
    field(label, wrap);
  }
  function note(text) {
    const p = document.createElement('p');
    p.style.cssText = 'font-size:13px;color:var(--muted);margin:0';
    p.textContent = text;
    configPanel.appendChild(p);
  }
}

function renderPreviewAndList() { renderPreview(); renderSlideList(); }
function render() { renderSlideList(); renderPreview(); renderConfig(); }

load();
