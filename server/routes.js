// API REST: CRUD de presentaciones y slides, sesiones e historial
import { Router } from 'express';
import { q } from './db.js';
import { aggregate } from './aggregate.js';

export const api = Router();

// Express 4 no captura errores en rutas async: este wrapper los envía
// al middleware de errores en lugar de tumbar el proceso.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const _get = api.get.bind(api), _post = api.post.bind(api),
      _put = api.put.bind(api), _delete = api.delete.bind(api);
api.get = (p, fn) => _get(p, wrap(fn));
api.post = (p, fn) => _post(p, wrap(fn));
api.put = (p, fn) => _put(p, wrap(fn));
api.delete = (p, fn) => _delete(p, wrap(fn));

// ── Presentaciones ─────────────────────────────────────────────────
api.get('/presentations', async (_req, res) => {
  const { rows } = await q(`
    SELECT p.*,
      (SELECT COUNT(*) FROM slides s WHERE s.presentation_id = p.id)::int AS slide_count,
      (SELECT COUNT(*) FROM sessions se WHERE se.presentation_id = p.id)::int AS session_count
    FROM presentations p ORDER BY p.updated_at DESC`);
  res.json(rows);
});

api.post('/presentations', async (req, res) => {
  const { rows } = await q(
    'INSERT INTO presentations (name) VALUES ($1) RETURNING *',
    [req.body.name || 'Presentación sin título']
  );
  res.status(201).json(rows[0]);
});

api.get('/presentations/:id', async (req, res) => {
  const { rows } = await q('SELECT * FROM presentations WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'No encontrada' });
  const slides = await q(
    'SELECT * FROM slides WHERE presentation_id=$1 ORDER BY position', [req.params.id]);
  res.json({ ...rows[0], slides: slides.rows });
});

api.put('/presentations/:id', async (req, res) => {
  const { rows } = await q(
    'UPDATE presentations SET name=$1, updated_at=now() WHERE id=$2 RETURNING *',
    [req.body.name, req.params.id]);
  res.json(rows[0]);
});

api.delete('/presentations/:id', async (req, res) => {
  await q('DELETE FROM presentations WHERE id=$1', [req.params.id]);
  res.status(204).end();
});

// ── Slides ─────────────────────────────────────────────────────────
api.post('/presentations/:id/slides', async (req, res) => {
  const { type, config } = req.body;
  const pos = await q(
    'SELECT COALESCE(MAX(position)+1,0) AS p FROM slides WHERE presentation_id=$1',
    [req.params.id]);
  const { rows } = await q(
    'INSERT INTO slides (presentation_id, position, type, config) VALUES ($1,$2,$3,$4) RETURNING *',
    [req.params.id, pos.rows[0].p, type, config || {}]);
  await q('UPDATE presentations SET updated_at=now() WHERE id=$1', [req.params.id]);
  res.status(201).json(rows[0]);
});

api.put('/slides/:id', async (req, res) => {
  const { type, config } = req.body;
  const { rows } = await q(
    'UPDATE slides SET type=COALESCE($1,type), config=COALESCE($2,config) WHERE id=$3 RETURNING *',
    [type, config, req.params.id]);
  res.json(rows[0]);
});

api.delete('/slides/:id', async (req, res) => {
  await q('DELETE FROM slides WHERE id=$1', [req.params.id]);
  res.status(204).end();
});

api.put('/presentations/:id/reorder', async (req, res) => {
  const { order } = req.body; // array de slide ids en el nuevo orden
  for (let i = 0; i < order.length; i++) {
    await q('UPDATE slides SET position=$1 WHERE id=$2 AND presentation_id=$3',
      [i, order[i], req.params.id]);
  }
  res.json({ ok: true });
});

// ── Sesiones (ejecuciones en vivo) ─────────────────────────────────
async function generateCode() {
  for (let i = 0; i < 20; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const { rows } = await q(
      "SELECT 1 FROM sessions WHERE code=$1 AND status='live'", [code]);
    if (!rows.length) return code;
  }
  throw new Error('No se pudo generar un código único');
}

api.post('/presentations/:id/sessions', async (req, res) => {
  const code = await generateCode();
  const { rows } = await q(
    'INSERT INTO sessions (presentation_id, code) VALUES ($1,$2) RETURNING *',
    [req.params.id, code]);
  res.status(201).json(rows[0]);
});

api.get('/sessions/:id', async (req, res) => {
  const { rows } = await q('SELECT * FROM sessions WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'No encontrada' });
  res.json(rows[0]);
});

// ── Historial ──────────────────────────────────────────────────────
api.get('/presentations/:id/history', async (req, res) => {
  const { rows } = await q(`
    SELECT se.*,
      (SELECT COUNT(*) FROM participants pa WHERE pa.session_id = se.id)::int AS participant_count,
      (SELECT COUNT(*) FROM responses r WHERE r.session_id = se.id)::int AS response_count
    FROM sessions se WHERE se.presentation_id=$1 ORDER BY se.started_at DESC`,
    [req.params.id]);
  res.json(rows);
});

// Resultados agregados de una sesión (para el historial)
api.get('/sessions/:id/results', async (req, res) => {
  const ses = await q('SELECT * FROM sessions WHERE id=$1', [req.params.id]);
  if (!ses.rows[0]) return res.status(404).json({ error: 'No encontrada' });
  const session = ses.rows[0];

  const slides = await q(
    'SELECT * FROM slides WHERE presentation_id=$1 ORDER BY position',
    [session.presentation_id]);
  const participants = await q(
    'SELECT * FROM participants WHERE session_id=$1', [req.params.id]);
  const responses = await q(`
    SELECT r.*, pa.name AS participant_name
    FROM responses r JOIN participants pa ON pa.id = r.participant_id
    WHERE r.session_id=$1 ORDER BY r.created_at`, [req.params.id]);

  const bySlide = {};
  for (const r of responses.rows) (bySlide[r.slide_id] ||= []).push(r);

  const results = slides.rows.map((slide) => ({
    slide,
    results: aggregate(slide, bySlide[slide.id] || [], participants.rows),
    responseCount: (bySlide[slide.id] || []).length,
  }));

  res.json({ session, participants: participants.rows.length, results });
});
