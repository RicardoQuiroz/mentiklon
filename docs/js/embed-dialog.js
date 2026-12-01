// Diálogo "</> Incrustar": genera el código <iframe> para Moodle u otro LMS.
// Lo usan el panel (botón de cada tarjeta) y el editor de una presentación.
import { updateEmbed, esc } from './supa.js';

const HTML = `
  <form method="dialog" class="modal-head">
    <h3>Incrustar <span id="embedName"></span></h3>
    <button class="btn ghost small" aria-label="Cerrar">✕</button>
  </form>
  <label class="switch-row">
    <input type="checkbox" id="embedOn">
    <span><b>Permitir incrustar esta presentación</b><br>
    <small>Mientras no la presentes, tus estudiantes verán una sala de espera. Cuando pulses <b>Presentar</b>, la pantalla cambiará sola para que puedan responder.</small></span>
  </label>
  <div id="embedBody">
    <label class="switch-row">
      <input type="checkbox" id="embedShowQ" checked>
      <span>Mostrar las preguntas en la sala de espera<br>
      <small>Si lo desmarcas, solo verán el tipo de cada actividad (útil para cuestionarios).</small></span>
    </label>
    <div class="field">
      <label for="embedHeight">Alto del marco</label>
      <select id="embedHeight" class="input">
        <option value="500">500 px</option>
        <option value="650" selected>650 px</option>
        <option value="800">800 px</option>
      </select>
    </div>
    <div class="field">
      <label for="embedCode">Código para pegar en Moodle</label>
      <textarea id="embedCode" class="input mono" rows="5" readonly></textarea>
    </div>
    <div class="modal-actions">
      <button class="btn" id="embedCopy" type="button">📋 Copiar código</button>
      <a class="btn secondary" id="embedOpen" target="_blank" rel="noopener">Abrir vista previa ↗</a>
      <button class="btn ghost small" id="embedRotate" type="button" title="Crea un enlace nuevo; los iframes ya pegados dejarán de funcionar">↻ Nuevo enlace</button>
    </div>
    <details class="help">
      <summary>¿Cómo lo pego en Moodle?</summary>
      <ol>
        <li>En tu curso, activa la edición y añade una <b>Página</b> o un <b>Área de texto y medios</b> (o edita la descripción de cualquier actividad).</li>
        <li>En el editor de texto, abre <b>Código fuente</b> (botón <code>&lt;/&gt;</code>, o <i>Herramientas → Código fuente</i>).</li>
        <li>Pega el código, guarda y listo. Si Moodle borra el iframe, pide al administrador que permita contenido incrustado para profesores (permiso <i>moodle/site:trustcontent</i>).</li>
      </ol>
    </details>
  </div>
  <p class="err" id="embedErr"></p>`;

let dlg = null;
let cur = null;        // presentación abierta (necesita id, name, embed_enabled, embed_token)
let onChange = null;
const $ = (id) => document.getElementById(id);

function url() {
  const u = new URL('embed.html', location.href);
  u.searchParams.set('t', cur.embed_token);
  if (!$('embedShowQ').checked) u.searchParams.set('q', '0');
  return u.href;
}

function draw() {
  $('embedName').textContent = `«${cur.name}»`;
  $('embedOn').checked = !!cur.embed_enabled;
  $('embedBody').hidden = !cur.embed_enabled;
  const u = url();
  $('embedCode').value = `<iframe src="${u}" title="${esc(cur.name)}" width="100%" height="${$('embedHeight').value}" `
    + `style="border:0;border-radius:12px;max-width:100%" allow="autoplay; fullscreen; clipboard-write" loading="lazy"></iframe>`;
  $('embedOpen').href = u;
}

async function save(fields) {
  $('embedErr').textContent = '';
  try {
    Object.assign(cur, await updateEmbed(cur.id, fields));
    draw();
    onChange?.(cur);
  } catch (e) { $('embedErr').textContent = e.message; draw(); }
}

function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.id = 'embedDlg';
  dlg.innerHTML = HTML;
  document.body.appendChild(dlg);
  $('embedOn').onchange = () => save({ embed_enabled: $('embedOn').checked });
  $('embedShowQ').onchange = draw;
  $('embedHeight').onchange = draw;
  $('embedCopy').onclick = async () => {
    try { await navigator.clipboard.writeText($('embedCode').value); }
    catch { $('embedCode').select(); document.execCommand('copy'); }
    $('embedCopy').textContent = '✅ Copiado';
    setTimeout(() => { $('embedCopy').textContent = '📋 Copiar código'; }, 1800);
  };
  $('embedRotate').onclick = () => {
    if (!confirm('¿Crear un enlace nuevo?\n\nLos iframes que ya hayas pegado en Moodle dejarán de funcionar y tendrás que pegar el código nuevo.')) return;
    save({ embed_token: crypto.randomUUID() });
  };
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

// p se actualiza en el sitio (embed_enabled, embed_token); change(p) avisa de cada cambio
export function openEmbed(p, change) {
  if (!dlg) build();
  cur = p;
  onChange = change;
  $('embedErr').textContent = '';
  draw();
  dlg.showModal();
}
