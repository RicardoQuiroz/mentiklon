// Elementos comunes de la interfaz: logo junto al nombre de la app,
// interruptor de modo oscuro (se recuerda en este navegador) y botón de
// cerrar sesión en las páginas del dueño.

const KEY = 'menti_dark';

export const isDark = () => document.documentElement.dataset.theme === 'dark';

export function setDark(on) {
  if (on) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  localStorage.setItem(KEY, on ? '1' : '0');
  window.dispatchEvent(new CustomEvent('themechange'));
}

// Por defecto sigue la preferencia del sistema si nunca se eligió
export function initDark() {
  const saved = localStorage.getItem(KEY);
  const on = saved === null ? matchMedia('(prefers-color-scheme: dark)').matches : saved === '1';
  if (on) document.documentElement.dataset.theme = 'dark';
}

export function initChrome({ onSignOut } = {}) {
  initDark();
  document.querySelectorAll('.logo').forEach((a) => {
    if (a.querySelector('img')) return;
    const img = document.createElement('img');
    img.src = 'img/logo.png';
    img.alt = '';
    a.prepend(img);
  });
  const bar = document.querySelector('.topbar');
  if (!bar) return;
  const logo = bar.querySelector('.logo');
  // (no en el editor, donde ese espacio es para el nombre de la presentación)
  if (logo && !bar.querySelector('.tagline, #presName')) {
    const tag = document.createElement('span');
    tag.className = 'tagline';
    tag.textContent = 'una herramienta para encuestas en tiempo real en línea';
    logo.after(tag);
  }
  const btn = document.createElement('button');
  btn.className = 'btn ghost icon-btn';
  const paint = () => {
    btn.textContent = isDark() ? '☀️' : '🌙';
    btn.title = isDark() ? 'Modo claro' : 'Modo oscuro';
  };
  btn.onclick = () => { setDark(!isDark()); paint(); };
  paint();
  bar.appendChild(btn);
  if (onSignOut) {
    const out = document.createElement('button');
    out.className = 'btn ghost small';
    out.textContent = 'Salir';
    out.title = 'Cerrar sesión';
    out.onclick = onSignOut;
    bar.appendChild(out);
  }
}
