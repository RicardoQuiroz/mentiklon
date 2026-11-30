// Panel de creación: lista de slides, vista previa en vivo (con el tema y
// datos de ejemplo) y panel de configuración con pestañas Contenido / Diseño.
import { TYPES, TYPE_GROUPS, VISUALIZATIONS, OPTION_MEDIA, newSlideConfig } from './types.js';
import {
  getPresentation, updatePresentation, addSlide, updateSlide, deleteSlide,
  createSession, uploadMedia, esc, qs,
} from './supa.js';
import {
  applyTheme, renderSlide, sampleResults, themeOf, DEFAULT_THEME, THEME_PRESETS, FONTS,
} from './render.js';
import { mediaHTML, parseMedia } from './media.js';
import { requireOwner, signOut } from './auth.js';
import { initChrome } from './ui.js';

initChrome({ onSignOut: signOut });
await requireOwner();

const presId = qs('id');
let pres = null;
let slides = [];
let current = 0;
let saveTimer = null;
let themeTimer = null;
let previewTimer = null;
let tab = 'content';        // content | design
let typeOpen = false;       // selector de tipo desplegado

const $ = (id) => document.getElementById(id);
const slideList = $('slideList');
const configPanel = $('configPanel');

// ── Carga inicial ───────────────────────────────────────────────────
async function load() {
  pres = await getPresentation(presId);
  pres.theme = themeOf(pres);
  slides = pres.slides;
  $('presName').value = pres.name;
  $('historyLink').href = `history.html?id=${presId}`;
  render();
}

// ── Guardado (con debounce) ─────────────────────────────────────────
const pendingSaves = new Set();

function scheduleSave() {
  $('saveState').textContent = 'Guardando…';
  if (slides[current]) pendingSaves.add(slides[current]);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCurrent, 500);
}

async function saveCurrent() {
  const toSave = [...pendingSaves];
  pendingSaves.clear();
  try {
    for (const s of toSave) await updateSlide(s.id, { type: s.type, config: s.config });
    $('saveState').textContent = 'Guardado ✓';
  } catch (e) {
    $('saveState').textContent = '⚠ No se pudo guardar';
    console.error(e);
  }
}

function scheduleThemeSave() {
  $('saveState').textContent = 'Guardando…';
  clearTimeout(themeTimer);
  themeTimer = setTimeout(async () => {
    try {
      await updatePresentation(presId, { theme: pres.theme });
      $('saveState').textContent = 'Guardado ✓';
    } catch (e) {
      $('saveState').textContent = '⚠ No se pudo guardar el diseño';
      console.error(e);
    }
  }, 500);
}

// Cambios en el contenido: guarda, refresca la vista previa y la miniatura
function changed() { scheduleSave(); schedulePreview(); renderSlideList(); }

$('presName').addEventListener('change', (e) => updatePresentation(presId, { name: e.target.value }));

$('presentBtn').onclick = async () => {
  if (!slides.length) return alert('Agrega al menos un slide');
  await saveCurrent();
  const ses = await createSession(presId);
  window.open(`present.html?session=${ses.id}`, '_blank');
};

// ── Lista de slides ────────────────────────────────────────────────
function renderSlideList() {
  slideList.innerHTML = '';
  slides.forEach((s, i) => {
    const t = TYPES[s.type];
    const el = document.createElement('div');
    el.className = 'slide-thumb' + (i === current ? ' active' : '');
    el.innerHTML = `<div class="n">${i + 1} · ${t.icon} ${t.label}${s.config.media ? ' · 🖼' : ''}</div>
      <div class="t"></div><button class="del" title="Borrar">✕</button>`;
    el.querySelector('.t').textContent = s.config.question || '(sin título)';
    el.onclick = () => { current = i; typeOpen = false; render(); };
    el.querySelector('.del').onclick = async (ev) => {
      ev.stopPropagation();
      if (!confirm('¿Borrar este slide?')) return;
      pendingSaves.delete(s);
      await deleteSlide(s.id);
      slides.splice(i, 1);
      current = Math.max(0, Math.min(current, slides.length - 1));
      render();
    };
    slideList.appendChild(el);
  });

  const add = document.createElement('button');
  add.className = 'btn secondary';
  add.textContent = '+ Añadir slide';
  add.onclick = async () => {
    const type = 'choice';
    const created = await addSlide(presId, type, newSlideConfig(type), slides.length);
    slides.push(created);
    current = slides.length - 1;
    tab = 'content';
    typeOpen = true; // un slide nuevo empieza eligiendo el tipo
    render();
  };
  slideList.appendChild(add);
}

// ── Vista previa en vivo ───────────────────────────────────────────
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, 120);
}

function renderPreview() {
  const s = slides[current];
  const surface = $('pvSlide');
  const theme = applyTheme(surface, pres.theme, { scale: 0.62 });
  const parts = { questionEl: $('pvQuestion'), mediaEl: $('pvMedia'), bodyEl: $('pvBody') };
  if (!s) {
    parts.questionEl.textContent = 'Agrega un slide para empezar';
    parts.mediaEl.hidden = true;
    parts.bodyEl.innerHTML = '';
    $('pvHint').hidden = true;
    return;
  }
  $('pvHint').hidden = false;
  renderSlide(parts, s, sampleResults(s), theme, { waitingText: 'Sin datos de ejemplo para este tipo' });
}

// ── Panel de configuración ─────────────────────────────────────────
function renderConfig() {
  configPanel.innerHTML = '';

  const tabs = document.createElement('div');
  tabs.className = 'panel-tabs';
  for (const [k, label] of [['content', '✏️ Contenido'], ['design', '🎨 Diseño']]) {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = tab === k ? 'active' : '';
    b.onclick = () => { tab = k; renderConfig(); };
    tabs.appendChild(b);
  }
  configPanel.appendChild(tabs);

  if (tab === 'design') return renderDesign();

  const s = slides[current];
  if (!s) { note('Agrega un slide con “+ Añadir slide”.'); return; }
  const c = s.config;

  // 1. Tipo de slide (colapsable)
  renderTypeSection(s);

  // 2. Visualización (justo después del tipo)
  const viz = VISUALIZATIONS[s.type];
  if (viz) {
    const grid = document.createElement('div');
    grid.className = 'viz-grid';
    for (const [v, label, icon] of viz.options) {
      const b = document.createElement('button');
      b.className = 'viz-btn' + ((c[viz.key] ?? viz.options[0][0]) === v ? ' active' : '');
      b.innerHTML = `<span>${icon}</span><span>${esc(label)}</span>`;
      b.onclick = () => {
        c[viz.key] = v;
        grid.querySelectorAll('.viz-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        changed();
      };
      grid.appendChild(b);
    }
    field('Tipo de visualización', grid);
  }

  // 3. Pregunta y su medio
  addTextarea('Pregunta / título', c.question, (v) => { c.question = v; });
  field('Imagen, audio o video de la pregunta', mediaField(c.media, (v) => { c.media = v; changed(); }));

  // 4. Opciones propias de cada tipo
  const om = OPTION_MEDIA[s.type];
  switch (s.type) {
    case 'choice':
      addList('Opciones', c.options, { mediaKey: om[1] });
      addCheck('Permitir varias respuestas', c.multiple, (v) => { c.multiple = v; });
      break;
    case 'wordcloud':
      addNumber('Palabras por participante', c.entries, 1, 5, (v) => { c.entries = v; });
      break;
    case 'open':
      note('Los participantes escriben una respuesta libre.');
      break;
    case 'scales':
      addList('Afirmaciones', c.statements);
      addNumber('Mínimo', c.min, 0, 9, (v) => { c.min = v; });
      addNumber('Máximo', c.max, 2, 10, (v) => { c.max = v; });
      break;
    case 'ranking':
      addList('Elementos a ordenar', c.items, { mediaKey: om[1] });
      break;
    case 'qa':
      note('Los participantes envían preguntas y votan las de otros.');
      break;
    case 'quiz_select':
      addList('Opciones', c.options, { mediaKey: om[1], radioIndex: c.correct, onRadio: (i) => { c.correct = i; } });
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
      addList('Opciones', c.options, { mediaKey: om[1] });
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
      field('Imagen sobre la que marcar', mediaField(c.image, (v) => { c.image = v; changed(); }, { accept: 'image/*' }));
      note('Los participantes marcarán un punto sobre esta imagen.');
      break;
    case 'form':
      addList('Campos del formulario', c.fields);
      break;
  }
}

function renderTypeSection(s) {
  const t = TYPES[s.type];
  const sec = document.createElement('div');
  sec.className = 'type-section' + (typeOpen ? ' open' : '');
  const head = document.createElement('button');
  head.className = 'type-header';
  head.innerHTML = `<span class="ico">${t.icon}</span>
    <span class="lbl"><small>Tipo de slide</small>${esc(t.label)}</span>
    <span class="chev">▾</span>`;
  head.onclick = () => { typeOpen = !typeOpen; renderConfig(); };
  sec.appendChild(head);

  if (typeOpen) {
    const body = document.createElement('div');
    body.className = 'type-body';
    for (const g of TYPE_GROUPS) {
      const lbl = document.createElement('div');
      lbl.className = 'group-label';
      lbl.textContent = g.group;
      body.appendChild(lbl);
      const grid = document.createElement('div');
      grid.className = 'type-grid';
      for (const ty of g.types) {
        const b = document.createElement('button');
        b.className = 'type-btn' + (s.type === ty ? ' active' : '');
        b.innerHTML = `<span>${TYPES[ty].icon}</span><span>${esc(TYPES[ty].label)}</span>`;
        b.onclick = () => {
          if (s.type !== ty) {
            s.type = ty;
            s.config = { ...newSlideConfig(ty), question: s.config.question, media: s.config.media || '' };
            changed();
          }
          typeOpen = false; // se pliega para mostrar enseguida las opciones del tipo
          render();
        };
        grid.appendChild(b);
      }
      body.appendChild(grid);
    }
    sec.appendChild(body);
  }
  configPanel.appendChild(sec);
}

// ── Pestaña Diseño (tema de toda la presentación) ──────────────────
function renderDesign() {
  const th = pres.theme;
  const setTheme = (patch) => {
    Object.assign(th, patch);
    scheduleThemeSave();
    schedulePreview();
  };

  note('El diseño se aplica a todos los slides de esta presentación, en la pantalla del presentador y en el celular de los participantes.');

  const sw = document.createElement('div');
  sw.className = 'swatches';
  for (const p of THEME_PRESETS) {
    const b = document.createElement('button');
    const active = p.bg === th.bg && p.text === th.text && p.accent === th.accent;
    b.className = 'swatch' + (active ? ' active' : '');
    b.style.cssText = `background:${p.bg};color:${p.text}`;
    b.innerHTML = `Aa<i style="background:${p.accent}"></i>${esc(p.name)}`;
    b.onclick = () => { setTheme({ bg: p.bg, text: p.text, accent: p.accent }); renderConfig(); };
    sw.appendChild(b);
  }
  field('Temas rápidos', sw);

  addColor('Color de fondo', th.bg, (v) => setTheme({ bg: v }));
  addColor('Color del texto', th.text, (v) => setTheme({ text: v }));
  addColor('Color de acento (gráficos)', th.accent, (v) => setTheme({ accent: v }));
  field('Imagen de fondo', mediaField(th.bgImage, (v) => { setTheme({ bgImage: v }); }, { accept: 'image/*', imageOnly: true }));

  const sel = document.createElement('select');
  sel.className = 'input';
  for (const [k, label] of FONTS) {
    const o = document.createElement('option');
    o.value = k; o.textContent = label; o.selected = k === th.font;
    sel.appendChild(o);
  }
  sel.onchange = () => setTheme({ font: sel.value });
  field('Tipo de letra', sel);

  const wrap = document.createElement('div');
  wrap.className = 'color-row';
  const range = document.createElement('input');
  range.type = 'range'; range.min = 20; range.max = 72; range.value = th.size;
  const out = document.createElement('b');
  out.textContent = `${th.size}px`;
  range.oninput = () => { out.textContent = `${range.value}px`; setTheme({ size: +range.value }); };
  wrap.append(range, out);
  field('Tamaño del título', wrap);

  const reset = document.createElement('button');
  reset.className = 'btn secondary small';
  reset.textContent = 'Restablecer diseño';
  reset.onclick = () => { pres.theme = { ...DEFAULT_THEME }; scheduleThemeSave(); schedulePreview(); renderConfig(); };
  configPanel.appendChild(reset);
}

// ── Controles reutilizables ────────────────────────────────────────
function field(labelText, control) {
  const f = document.createElement('div');
  f.className = 'field';
  const l = document.createElement('label');
  l.textContent = labelText;
  f.append(l, control);
  configPanel.appendChild(f);
  return f;
}
function note(text) {
  const p = document.createElement('p');
  p.style.cssText = 'font-size:13px;color:var(--muted);margin:0';
  p.textContent = text;
  configPanel.appendChild(p);
}
function addText(label, val, on) {
  const i = document.createElement('input');
  i.className = 'input'; i.value = val ?? '';
  i.oninput = () => { on(i.value); changed(); };
  field(label, i);
}
function addTextarea(label, val, on) {
  const i = document.createElement('textarea');
  i.className = 'input'; i.rows = 2; i.value = val ?? '';
  i.oninput = () => { on(i.value); changed(); };
  field(label, i);
}
function addNumber(label, val, min, max, on) {
  const i = document.createElement('input');
  i.type = 'number'; i.className = 'input'; i.value = val ?? ''; i.min = min; i.max = max;
  i.oninput = () => { if (i.value !== '') { on(Number(i.value)); changed(); } };
  field(label, i);
}
function addCheck(label, val, on) {
  const i = document.createElement('input');
  i.type = 'checkbox'; i.checked = !!val;
  i.onchange = () => { on(i.checked); changed(); };
  const f = field(label, i);
  f.classList.add('inline');
}
function addColor(label, val, on) {
  const row = document.createElement('div');
  row.className = 'color-row';
  const pick = document.createElement('input');
  pick.type = 'color'; pick.value = val;
  const hex = document.createElement('input');
  hex.className = 'input'; hex.value = val; hex.maxLength = 7; hex.style.maxWidth = '110px';
  pick.oninput = () => { hex.value = pick.value; on(pick.value); };
  hex.oninput = () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { pick.value = hex.value; on(hex.value); } };
  row.append(pick, hex);
  field(label, row);
}

// Campo de medio: URL (imagen, audio, video o YouTube) o subir archivo
function mediaField(val, on, { accept = 'image/*,audio/*,video/*', imageOnly = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'media-field';
  const row = document.createElement('div');
  row.className = 'row';
  const url = document.createElement('input');
  url.className = 'input';
  url.placeholder = imageOnly ? 'URL de imagen' : 'URL de imagen, audio, video o YouTube';
  url.value = val || '';
  const file = document.createElement('input');
  file.type = 'file'; file.accept = accept; file.hidden = true;
  const up = document.createElement('button');
  up.className = 'btn secondary small'; up.textContent = '⬆'; up.title = 'Subir archivo (máx. 20 MB)';
  const clear = document.createElement('button');
  clear.className = 'btn secondary small'; clear.textContent = '✕'; clear.title = 'Quitar';
  const pv = document.createElement('div');
  pv.className = 'mf-preview';
  const paint = () => {
    const m = parseMedia(url.value);
    pv.innerHTML = m ? mediaHTML(url.value, m.kind === 'audio' ? 'option' : 'thumb') : '';
    clear.hidden = !url.value;
  };
  url.oninput = () => { on(url.value.trim()); paint(); };
  up.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    up.disabled = true; up.textContent = '…';
    try {
      url.value = await uploadMedia(f);
      on(url.value); paint();
    } catch (e) {
      alert('No se pudo subir el archivo: ' + e.message);
    } finally {
      up.disabled = false; up.textContent = '⬆'; file.value = '';
    }
  };
  clear.onclick = () => { url.value = ''; on(''); paint(); };
  row.append(url, up, clear, file);
  wrap.append(row, pv);
  paint();
  return wrap;
}

// Lista editable; con mediaKey cada elemento puede llevar su propio medio
function addList(label, arr, { radioIndex, onRadio, mediaKey } = {}) {
  const s = slides[current];
  const media = mediaKey ? (s.config[mediaKey] ||= []) : null;
  if (media) while (media.length < arr.length) media.push('');
  const wrap = document.createElement('div');
  wrap.className = 'list-editor';
  const openMedia = new Set(media ? media.map((m, i) => (m ? i : -1)).filter((i) => i >= 0) : []);
  const draw = () => {
    wrap.innerHTML = '';
    arr.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      if (onRadio) {
        const r = document.createElement('input');
        r.type = 'radio'; r.name = 'correct'; r.checked = i === radioIndex;
        r.title = 'Respuesta correcta';
        r.onchange = () => { radioIndex = i; onRadio(i); changed(); };
        row.appendChild(r);
      }
      const inp = document.createElement('input');
      inp.className = 'input'; inp.value = item;
      inp.oninput = () => { arr[i] = inp.value; changed(); };
      row.appendChild(inp);
      if (media) {
        const mb = document.createElement('button');
        mb.className = 'btn secondary small' + (media[i] ? ' media-on' : '');
        mb.textContent = '🖼'; mb.title = 'Imagen, audio o video de esta opción';
        mb.onclick = () => { openMedia.has(i) ? openMedia.delete(i) : openMedia.add(i); draw(); };
        row.appendChild(mb);
      }
      const del = document.createElement('button');
      del.className = 'btn secondary small'; del.textContent = '✕';
      del.onclick = () => {
        arr.splice(i, 1);
        if (media) media.splice(i, 1);
        if (onRadio && radioIndex >= arr.length) { radioIndex = Math.max(0, arr.length - 1); onRadio(radioIndex); }
        openMedia.clear();
        if (media) media.forEach((m, k) => m && openMedia.add(k));
        changed(); draw();
      };
      row.appendChild(del);
      wrap.appendChild(row);
      if (media && openMedia.has(i)) {
        const box = document.createElement('div');
        box.className = 'item-media';
        box.appendChild(mediaField(media[i], (v) => { media[i] = v; changed(); }));
        wrap.appendChild(box);
      }
    });
    const add = document.createElement('button');
    add.className = 'btn small secondary'; add.textContent = '+ Añadir';
    add.onclick = () => { arr.push(''); if (media) media.push(''); changed(); draw(); };
    wrap.appendChild(add);
  };
  draw();
  field(label, wrap);
}

function render() { renderSlideList(); renderPreview(); renderConfig(); }

window.addEventListener('resize', schedulePreview);
load();
