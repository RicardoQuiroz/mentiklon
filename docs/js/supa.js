// Capa de datos: reemplaza la API REST y Socket.IO de la versión con
// servidor propio. Habla directamente con Supabase (PostgREST + Realtime).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

if (SUPABASE_URL.includes('TU-PROYECTO')) {
  alert('Configura docs/js/config.js con la URL y la clave anon de tu proyecto de Supabase');
}

// Las tablas viven en el esquema "mentiklon" (ver supabase/01_schema.sql)
export const SCHEMA = 'mentiklon';
export const supa = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { db: { schema: SCHEMA } });

const fail = (error) => { if (error) throw new Error(error.message); };

// ── Presentaciones ─────────────────────────────────────────────────
export async function listPresentations() {
  const { data, error } = await supa
    .from('presentations')
    .select('*, slides(id, position, type, config, responses(count)), sessions(id, status, participants(count))')
    .order('updated_at', { ascending: false });
  fail(error);
  return data.map((p) => {
    const slides = (p.slides || []).sort((a, b) => a.position - b.position);
    const sessions = p.sessions || [];
    return {
      ...p,
      slides,
      slide_count: slides.length,
      session_count: sessions.length,
      live_count: sessions.filter((s) => s.status === 'live').length,
      response_count: slides.reduce((n, s) => n + (s.responses?.[0]?.count ?? 0), 0),
      participant_count: sessions.reduce((n, s) => n + (s.participants?.[0]?.count ?? 0), 0),
    };
  });
}

// Fija o desfija una presentación (no cambia su fecha de modificación)
export async function setPinned(id, pinned) {
  const { error } = await supa.from('presentations').update({ pinned }).eq('id', id);
  fail(error);
}

// Reinicia el contador: borra todas las sesiones de la presentación
// (y con ellas, por cascada, sus participantes y respuestas).
export async function resetResponses(presentationId) {
  const { error } = await supa.from('sessions').delete().eq('presentation_id', presentationId);
  fail(error);
}

export async function createPresentation(name) {
  const { data, error } = await supa.from('presentations')
    .insert({ name }).select().single();
  fail(error);
  return data;
}

export async function getPresentation(id) {
  const { data, error } = await supa.from('presentations')
    .select('*, slides(*)').eq('id', id).single();
  fail(error);
  data.slides.sort((a, b) => a.position - b.position);
  return data;
}

export async function updatePresentation(id, fields) {
  fail((await supa.from('presentations')
    .update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id)).error);
}

// Duplica una presentación completa: diseño, etiquetas, color y slides
// (sin respuestas ni historial; la incrustación empieza desactivada).
export async function duplicatePresentation(id) {
  const src = await getPresentation(id);
  const { data: copy, error } = await supa.from('presentations').insert({
    name: `${src.name} (copia)`.slice(0, 200),
    theme: src.theme, tags: src.tags || [], card_color: src.card_color || null,
  }).select().single();
  fail(error);
  if (src.slides.length) {
    try {
      await copySlides(src.slides, copy.id);
    } catch (e) {
      await deletePresentation(copy.id); // no dejar una copia a medias
      throw e;
    }
  }
  return copy;
}

export async function deletePresentation(id) {
  fail((await supa.from('presentations').delete().eq('id', id)).error);
}

// ── Slides ─────────────────────────────────────────────────────────
export async function addSlide(presentationId, type, config, position) {
  const { data, error } = await supa.from('slides')
    .insert({ presentation_id: presentationId, type, config, position })
    .select().single();
  fail(error);
  return data;
}

export async function updateSlide(id, { type, config }) {
  fail((await supa.from('slides').update({ type, config }).eq('id', id)).error);
}

export async function deleteSlide(id) {
  fail((await supa.from('slides').delete().eq('id', id)).error);
}

// Guarda el nuevo orden (posición = índice en la lista); solo toca los que cambian
export async function reorderSlides(list) {
  const changed = list.map((s, i) => [s, i]).filter(([s, i]) => s.position !== i);
  const results = await Promise.all(changed.map(([s, i]) =>
    supa.from('slides').update({ position: i }).eq('id', s.id)));
  results.forEach((r) => fail(r.error));
  changed.forEach(([s, i]) => { s.position = i; });
  return changed.length;
}

// Color de fondo de la tarjeta en el panel (no cambia la fecha de modificación)
export async function setCardColor(id, color) {
  const { error } = await supa.from('presentations').update({ card_color: color || null }).eq('id', id);
  fail(error);
}

// Lista ligera de presentaciones (para elegir destino al copiar/mover)
export async function listPresentationNames() {
  const { data, error } = await supa.from('presentations').select('id, name').order('name');
  fail(error);
  return data;
}

// Copia slides (tipo + configuración) al final de otra presentación.
// No copia respuestas. Devuelve los slides creados.
export async function copySlides(list, targetId) {
  const { data: last, error: e1 } = await supa.from('slides').select('position')
    .eq('presentation_id', targetId).order('position', { ascending: false }).limit(1);
  fail(e1);
  let pos = (last[0]?.position ?? -1) + 1;
  const rows = list.map((s) => ({
    presentation_id: targetId, type: s.type,
    config: structuredClone(s.config), position: pos++,
  }));
  const { data, error } = await supa.from('slides').insert(rows).select();
  fail(error);
  await updatePresentation(targetId, {});
  return data.sort((a, b) => a.position - b.position);
}

// Mueve slides: los copia al destino y los borra del origen
// (sus respuestas, que pertenecen a sesiones del origen, se borran).
export async function moveSlides(list, targetId) {
  const created = await copySlides(list, targetId);
  const { error } = await supa.from('slides').delete().in('id', list.map((s) => s.id));
  fail(error);
  return created;
}

// Estadísticas de respuestas de una presentación (para el botón Reiniciar)
export async function getResponseStats(presentationId) {
  const [ses, sl] = await Promise.all([
    supa.from('sessions').select('id, status, participants(count)').eq('presentation_id', presentationId),
    supa.from('slides').select('id, responses(count)').eq('presentation_id', presentationId),
  ]);
  fail(ses.error); fail(sl.error);
  const perSlide = Object.fromEntries(sl.data.map((s) => [s.id, s.responses?.[0]?.count ?? 0]));
  return {
    session_count: ses.data.length,
    live_count: ses.data.filter((s) => s.status === 'live').length,
    participant_count: ses.data.reduce((n, s) => n + (s.participants?.[0]?.count ?? 0), 0),
    response_count: Object.values(perSlide).reduce((a, b) => a + b, 0),
    perSlide,
  };
}

// ── Sesiones ───────────────────────────────────────────────────────
export async function createSession(presentationId) {
  for (let i = 0; i < 20; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const { data, error } = await supa.from('sessions')
      .insert({ presentation_id: presentationId, code }).select().single();
    if (!error) return data;
    if (!String(error.message).match(/duplicate|unique/i)) fail(error);
  }
  throw new Error('No se pudo generar un código único');
}

export async function getSession(id) {
  const { data, error } = await supa.from('sessions').select('*').eq('id', id).single();
  fail(error);
  return data;
}

export async function getLiveSessionByCode(code) {
  const { data, error } = await supa.from('sessions')
    .select('*').eq('code', code).eq('status', 'live').maybeSingle();
  fail(error);
  return data; // null si no existe
}

export async function updateSession(id, fields) {
  fail((await supa.from('sessions').update(fields).eq('id', id)).error);
}

export async function listSessions(presentationId) {
  const { data, error } = await supa.from('sessions')
    .select('*, participants(count), responses(count)')
    .eq('presentation_id', presentationId)
    .order('started_at', { ascending: false });
  fail(error);
  return data.map((s) => ({
    ...s,
    participant_count: s.participants?.[0]?.count ?? 0,
    response_count: s.responses?.[0]?.count ?? 0,
  }));
}

// ── Participantes ──────────────────────────────────────────────────
export async function joinParticipant(sessionId, name, token) {
  if (token) {
    const { data } = await supa.from('participants')
      .select('*').eq('token', token).eq('session_id', sessionId).maybeSingle();
    if (data) return data;
  }
  const newToken = crypto.randomUUID();
  const { data, error } = await supa.from('participants')
    .insert({ session_id: sessionId, token: newToken, name: (name || 'Anónimo').slice(0, 40) })
    .select().single();
  fail(error);
  return data;
}

export async function listParticipants(sessionId) {
  const { data, error } = await supa.from('participants')
    .select('*').eq('session_id', sessionId);
  fail(error);
  return data;
}

export async function addScore(participant, points) {
  // función en la BD: solo suma si el token del participante coincide (máx. 1000)
  const { data, error } = await supa.rpc('add_score', {
    p_participant: participant.id, p_token: participant.token, p_points: points,
  });
  fail(error);
  return data;
}

// ── Respuestas ─────────────────────────────────────────────────────
const MULTI_RESPONSE_TYPES = new Set(['qa']);

export async function submitResponse(sessionId, slideType, slideId, participantId, payload) {
  if (!MULTI_RESPONSE_TYPES.has(slideType)) {
    const { data } = await supa.from('responses').select('id')
      .eq('session_id', sessionId).eq('slide_id', slideId)
      .eq('participant_id', participantId)
      .maybeSingle();
    if (data) {
      fail((await supa.from('responses')
        .update({ payload, created_at: new Date().toISOString() }).eq('id', data.id)).error);
      return;
    }
  }
  fail((await supa.from('responses').insert({
    session_id: sessionId, slide_id: slideId, participant_id: participantId, payload,
  })).error);
}

export async function getResponses(sessionId, slideId) {
  const { data, error } = await supa.from('responses')
    .select('*, participants(name)')
    .eq('session_id', sessionId).eq('slide_id', slideId)
    .order('created_at');
  fail(error);
  return data.map((r) => ({ ...r, participant_name: r.participants?.name || 'Anónimo' }));
}

export async function hasResponded(sessionId, slideId, participantId) {
  const { data, error } = await supa.from('responses').select('id')
    .eq('session_id', sessionId).eq('slide_id', slideId)
    .eq('participant_id', participantId).limit(1);
  fail(error);
  return data.length > 0;
}

export async function getAllSessionData(sessionId) {
  const session = await getSession(sessionId);
  const pres = await getPresentation(session.presentation_id);
  const participants = await listParticipants(sessionId);
  const { data: responses, error } = await supa.from('responses')
    .select('*, participants(name)').eq('session_id', sessionId).order('created_at');
  fail(error);
  return {
    session, presentation: pres, slides: pres.slides, participants,
    responses: responses.map((r) => ({ ...r, participant_name: r.participants?.name || 'Anónimo' })),
  };
}

// ── Tiempo real ────────────────────────────────────────────────────
// Suscripción a los cambios de una sesión. Callbacks:
//   onResponse()      → llegó/cambió un voto
//   onSession(row)    → cambió la sesión (slide actual, quiz, fin)
//   onParticipants()  → se unió alguien
export function watchSession(sessionId, { onResponse, onSession, onParticipants }) {
  const channel = supa.channel(`session-${sessionId}`)
    .on('postgres_changes',
      { event: '*', schema: SCHEMA, table: 'responses', filter: `session_id=eq.${sessionId}` },
      () => onResponse?.())
    .on('postgres_changes',
      { event: 'UPDATE', schema: SCHEMA, table: 'sessions', filter: `id=eq.${sessionId}` },
      (p) => onSession?.(p.new))
    .on('postgres_changes',
      { event: 'INSERT', schema: SCHEMA, table: 'participants', filter: `session_id=eq.${sessionId}` },
      () => onParticipants?.())
    .subscribe();
  return () => supa.removeChannel(channel);
}

// ── Incrustación (iframe en un LMS como Moodle) ─────────────────────
// Datos mínimos para la sala de espera; null si el enlace no es válido
// o la incrustación está desactivada.
export async function getEmbedInfo(token) {
  const { data, error } = await supa.rpc('embed_info', { p_token: token });
  fail(error);
  return data;
}

export async function updateEmbed(id, fields) {
  const { data, error } = await supa.from('presentations')
    .update(fields).eq('id', id).select('embed_enabled, embed_token').single();
  fail(error);
  return data;
}

// Avisa cuando se abre o cierra una sesión de la presentación
export function watchPresentationSessions(presentationId, onChange) {
  const channel = supa.channel(`pres-${presentationId}-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes',
      { event: '*', schema: SCHEMA, table: 'sessions', filter: `presentation_id=eq.${presentationId}` },
      () => onChange())
    .subscribe();
  return () => supa.removeChannel(channel);
}

// ── Etiquetas ───────────────────────────────────────────────────────
export function cleanTag(t) {
  return String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);
}

export async function setTags(id, tags) {
  const seen = new Set();
  const clean = tags.map(cleanTag).filter((t) => {
    const k = t.toLowerCase();
    if (!t || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const { error } = await supa.from('presentations').update({ tags: clean }).eq('id', id);
  fail(error);
  return clean;
}

// ── Archivos multimedia (Supabase Storage, solo el dueño sube) ──────
export const MEDIA_BUCKET = 'mentiklon-media';

export async function uploadMedia(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('El archivo supera 20 MB');
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supa.storage.from(MEDIA_BUCKET)
    .upload(path, file, { contentType: file.type, cacheControl: '31536000' });
  fail(error);
  return supa.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

// ── Utilidades compartidas ────────────────────────────────────────
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const qs = (k) => new URLSearchParams(location.search).get(k);

export const PALETTE = ['#196cff', '#ff5c74', '#ffc94d', '#2ec5a5', '#9b6cff', '#ff9350', '#37b6ff', '#7bd44d'];
