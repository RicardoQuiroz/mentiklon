// Vista incrustable (iframe en Moodle u otro LMS).
// Mientras la presentación no tenga una sesión en vivo, muestra una sala de
// espera con el título y las actividades que vienen. En cuanto el dueño pulsa
// "Presentar", pasa sola a la pantalla de votación (join.html) con el código
// ya puesto; al finalizar la sesión, join.html vuelve aquí.
import { getEmbedInfo, watchPresentationSessions, esc, qs } from './supa.js';
import { TYPES } from './types.js';
import { applyTheme, themeOf } from './render.js';

const $ = (id) => document.getElementById(id);
const token = (qs('t') || '').trim();
const showQuestions = qs('q') !== '0';
const POLL_MS = 15000;   // respaldo por si el tiempo real no llega (redes escolares)

let watching = null;
let pollTimer = null;
let leaving = false;

function fatal(msg) {
  applyTheme($('wrap'), {}, { scale: 0.7, followDark: true });
  $('status').classList.add('off');
  $('statusTxt').textContent = 'No disponible';
  $('title').textContent = 'Actividad no disponible';
  $('lead').textContent = msg;
  $('list').innerHTML = '';
}

function goLive(code) {
  if (leaving) return;
  leaving = true;
  const url = new URL('join.html', location.href);
  url.searchParams.set('code', code);
  url.searchParams.set('embed', token);
  if (!showQuestions) url.searchParams.set('q', '0');
  location.replace(url);
}

function render(info) {
  applyTheme($('wrap'), themeOf(info), { scale: 0.7, followDark: true });
  document.title = info.name;
  $('title').textContent = info.name;
  $('statusTxt').textContent = 'Esperando a que tu profesor inicie la actividad';
  const n = info.slides.length;
  $('lead').textContent = n
    ? `${n === 1 ? 'Te espera 1 actividad' : `Te esperan ${n} actividades`}. Esta pantalla cambiará sola cuando empiece; no hace falta recargar.`
    : 'Esta pantalla cambiará sola cuando empiece; no hace falta recargar.';
  $('list').innerHTML = info.slides.map((s, i) => {
    const t = TYPES[s.type];
    const quiz = s.type.startsWith('quiz');
    const text = showQuestions ? esc(s.question || t?.label || '') : esc(t?.label || s.type);
    return `<li><span class="ic">${t?.icon || '•'}</span><span class="n">${i + 1}</span>`
      + `<span class="t">${text}${showQuestions && quiz ? ' <small>(cuestionario)</small>' : ''}</span></li>`;
  }).join('');
}

async function check() {
  try {
    const info = await getEmbedInfo(token);
    if (!info) {
      fatal('El enlace no es válido o el profesor desactivó la incrustación de esta presentación.');
      stop();
      return;
    }
    if (info.live_code) { goLive(info.live_code); return; }
    render(info);
    if (!watching) watching = watchPresentationSessions(info.id, check);
  } catch (e) {
    $('statusTxt').textContent = 'Sin conexión, reintentando…';
  }
}

function stop() {
  watching?.();
  watching = null;
  clearInterval(pollTimer);
}

if (!/^[0-9a-f-]{36}$/i.test(token)) {
  fatal('Falta el identificador de la actividad en la dirección del iframe.');
} else {
  check();
  pollTimer = setInterval(check, POLL_MS);
  // Al volver a la pestaña, comprobar enseguida
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
