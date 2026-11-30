// Medios incrustados (imagen, audio, video y YouTube) a partir de una URL.
// Se usan en la pregunta de cada slide y en las opciones de respuesta.

const AUDIO = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus)(\?|#|$)/i;
const VIDEO = /\.(mp4|webm|ogv|mov|m4v)(\?|#|$)/i;

export function youtubeId(url) {
  const m = String(url || '').match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/i,
  );
  return m ? m[1] : null;
}

// Devuelve { kind: 'youtube'|'audio'|'video'|'image', src } o null
export function parseMedia(url) {
  const u = String(url || '').trim();
  if (!u) return null;
  const yt = youtubeId(u);
  if (yt) return { kind: 'youtube', src: `https://www.youtube-nocookie.com/embed/${yt}`, id: yt };
  if (AUDIO.test(u)) return { kind: 'audio', src: u };
  if (VIDEO.test(u)) return { kind: 'video', src: u };
  return { kind: 'image', src: u };
}

const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// HTML del medio. size: 'question' | 'option' | 'thumb'
export function mediaHTML(url, size = 'question') {
  const m = parseMedia(url);
  if (!m) return '';
  const cls = `media media-${size} media-${m.kind}`;
  switch (m.kind) {
    case 'youtube':
      if (size === 'thumb') {
        return `<span class="${cls}"><img src="https://i.ytimg.com/vi/${m.id}/mqdefault.jpg" alt="YouTube"><b>▶</b></span>`;
      }
      return `<span class="${cls}"><iframe src="${attr(m.src)}" title="YouTube" loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></span>`;
    case 'audio':
      if (size === 'thumb') return `<span class="${cls}">🔊</span>`;
      return `<span class="${cls}"><audio controls preload="none" src="${attr(m.src)}"></audio></span>`;
    case 'video':
      if (size === 'thumb') return `<span class="${cls}">🎬</span>`;
      return `<span class="${cls}"><video controls preload="metadata" src="${attr(m.src)}"></video></span>`;
    default:
      return `<span class="${cls}"><img src="${attr(m.src)}" alt="" loading="lazy"></span>`;
  }
}

// Evita que tocar un reproductor dentro de un botón dispare el botón
export function shieldMedia(root) {
  root.querySelectorAll('.media audio, .media video, .media iframe').forEach((el) => {
    el.addEventListener('click', (e) => e.stopPropagation());
  });
}
