// Vista del presentador (versión Supabase): código + QR + enlace directo,
// navegación y resultados en vivo vía Supabase Realtime.
import { aggregate } from './aggregate.js';
import {
  getSession, updateSession, getPresentation, getResponses, listParticipants,
  watchSession, qs,
} from './supa.js';
import { requireOwner } from './auth.js';
import { initDark } from './ui.js';
import { applyTheme, renderSlide, themeOf } from './render.js';

initDark();
await requireOwner();

const sessionId = qs('session');
let session = null;
let slides = [];
let theme = null;
let index = 0;
let countdownInt = null;
let refreshTimer = null;

const $ = (id) => document.getElementById(id);
const parts = { questionEl: $('question'), mediaEl: $('media'), bodyEl: $('body') };

// URL de votación con el código incluido (se puede copiar y pegar)
export const joinLink = (code) => new URL(`join.html?code=${code}`, location.href).href;

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}

// QR a pantalla completa; se cierra con clic o Esc
function showBigQr(qrOpts, code) {
  const ov = document.createElement('div');
  ov.className = 'qr-big';
  ov.innerHTML = `<div class="qr-card"></div><div>Escanea el código o usa <b>${code}</b></div><small>Clic o Esc para cerrar</small>`;
  new QRCode(ov.querySelector('.qr-card'), qrOpts);
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  ov.onclick = close;
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(ov);
}

// ── Carga y suscripción ────────────────────────────────────────────
async function init() {
  session = await getSession(sessionId);
  const pres = await getPresentation(session.presentation_id);
  slides = pres.slides;
  theme = applyTheme($('wrap'), themeOf(pres), { followDark: true });
  index = session.current_slide;
  document.title = `${pres.name} · en vivo`;

  $('code').textContent = session.code.replace(/(\d{3})(\d{3})/, '$1 $2');
  const joinUrl = new URL('join.html', location.href).href;
  const direct = joinLink(session.code);
  $('joinUrl').textContent = joinUrl.replace(/^https?:\/\//, '');
  // QR grande y con corrección M (menos módulos que H): se lee mejor desde lejos
  const qrOpts = { text: direct, width: 600, height: 600, correctLevel: QRCode.CorrectLevel.M };
  new QRCode($('qrbox'), qrOpts);
  $('qrbox').onclick = () => showBigQr(qrOpts, $('code').textContent);
  $('copyBtn').onclick = async () => {
    try { await navigator.clipboard.writeText(direct); toast('Enlace copiado: ' + direct); }
    catch { prompt('Copia este enlace:', direct); }
  };

  watchSession(sessionId, {
    onResponse: () => queueRefresh(),
    onParticipants: () => refreshCount(),
  });

  refreshCount();
  await showSlide();
}

// Agrupa ráfagas de votos en un solo refetch
function queueRefresh() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(async () => {
    refreshTimer = null;
    await renderCurrent();
  }, 400);
}

async function refreshCount() {
  const ps = await listParticipants(sessionId);
  $('pCount').textContent = ps.length;
}

// ── Navegación ─────────────────────────────────────────────────────
$('prevBtn').onclick = () => go(index - 1);
$('nextBtn').onclick = () => go(index + 1);
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') go(index + 1);
  if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(index - 1);
});

async function go(i) {
  if (i < 0 || i >= slides.length) return;
  index = i;
  stopCountdown();
  document.onkeyup = null;
  await updateSession(sessionId, { current_slide: index, quiz_state: null });
  await showSlide();
}

$('endBtn').onclick = async () => {
  if (!confirm('¿Finalizar la sesión? Los resultados quedarán en el historial.')) return;
  await updateSession(sessionId, { status: 'ended', ended_at: new Date().toISOString() });
  location.href = `history.html?id=${session.presentation_id}`;
};

$('startBtn').onclick = async () => {
  const s = slides[index];
  const timeLimit = s.config.timeLimit ?? 30;
  await updateSession(sessionId, {
    quiz_state: { slideId: s.id, startedAt: Date.now(), timeLimit },
  });
  startCountdown(timeLimit);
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

// ── Render ─────────────────────────────────────────────────────────
async function showSlide() {
  const s = slides[index];
  if (!s) return;
  $('slidePos').textContent = `${index + 1} / ${slides.length}`;
  $('startBtn').hidden = !['quiz_select', 'quiz_type'].includes(s.type);
  await renderCurrent();
}

async function renderCurrent() {
  const s = slides[index];
  if (!s) return;
  const [responses, participants] = await Promise.all([
    getResponses(sessionId, s.id),
    listParticipants(sessionId),
  ]);
  if (slides[index] !== s) return; // cambió de slide mientras cargaba
  renderSlide(parts, s, aggregate(s, responses, participants), theme, { interactive: true });
}

init();
