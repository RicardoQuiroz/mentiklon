// Tiempo real con Socket.IO.
// Cada sesión en vivo tiene una sala "session:<id>". Presentador y
// participantes se unen a ella; los votos se persisten en PostgreSQL,
// se agregan y el resultado se difunde a toda la sala al instante.
import crypto from 'crypto';
import { q } from './db.js';
import { aggregate, MULTI_RESPONSE_TYPES, QUIZ_TYPES, quizScore, isQuizCorrect } from './aggregate.js';

// Estado en memoria por sesión: cuándo se inició la pregunta de quiz
const quizTimers = new Map(); // sessionId -> { slideId, startedAt, timeLimit }

async function getSession(where, param) {
  const { rows } = await q(`SELECT * FROM sessions WHERE ${where}`, [param]);
  return rows[0] || null;
}

async function getSlides(presentationId) {
  const { rows } = await q(
    'SELECT * FROM slides WHERE presentation_id=$1 ORDER BY position', [presentationId]);
  return rows;
}

async function getResults(session, slide) {
  const responses = await q(`
    SELECT r.*, pa.name AS participant_name
    FROM responses r JOIN participants pa ON pa.id = r.participant_id
    WHERE r.session_id=$1 AND r.slide_id=$2 ORDER BY r.created_at`,
    [session.id, slide.id]);
  const participants = await q(
    'SELECT * FROM participants WHERE session_id=$1', [session.id]);
  return aggregate(slide, responses.rows, participants.rows);
}

async function participantCount(io, sessionId) {
  const room = await io.in(`session:${sessionId}`).fetchSockets();
  return room.filter((s) => s.data.role === 'participant').length;
}

export function initSockets(io) {
  io.on('connection', (socket) => {

    // ── Presentador ────────────────────────────────────────────────
    socket.on('presenter:join', async ({ sessionId }, ack) => {
      try {
        const session = await getSession('id=$1', sessionId);
        if (!session) return ack?.({ error: 'Sesión no encontrada' });
        const slides = await getSlides(session.presentation_id);
        socket.data = { role: 'presenter', sessionId: session.id };
        socket.join(`session:${session.id}`);
        const slide = slides[session.current_slide];
        ack?.({
          session, slides,
          results: slide ? await getResults(session, slide) : null,
          participants: await participantCount(io, session.id),
        });
      } catch (e) { ack?.({ error: e.message }); }
    });

    socket.on('presenter:slide', async ({ index }, ack) => {
      try {
        const { sessionId } = socket.data;
        await q('UPDATE sessions SET current_slide=$1 WHERE id=$2', [index, sessionId]);
        const session = await getSession('id=$1', sessionId);
        const slides = await getSlides(session.presentation_id);
        const slide = slides[index];
        quizTimers.delete(sessionId); // reinicia countdown de quiz al cambiar de slide
        const results = slide ? await getResults(session, slide) : null;
        io.to(`session:${sessionId}`).emit('slide:changed', { index, slide, results });
        ack?.({ ok: true, results });
      } catch (e) { ack?.({ error: e.message }); }
    });

    // Inicia el countdown de una pregunta de quiz
    socket.on('presenter:start-question', async ({ slideId, timeLimit = 30 }) => {
      const { sessionId } = socket.data;
      quizTimers.set(sessionId, { slideId, startedAt: Date.now(), timeLimit });
      io.to(`session:${sessionId}`).emit('question:started', { slideId, timeLimit });
    });

    socket.on('presenter:end', async (_data, ack) => {
      const { sessionId } = socket.data;
      await q("UPDATE sessions SET status='ended', ended_at=now() WHERE id=$1", [sessionId]);
      quizTimers.delete(sessionId);
      io.to(`session:${sessionId}`).emit('session:ended');
      ack?.({ ok: true });
    });

    // ── Participante ───────────────────────────────────────────────
    socket.on('participant:join', async ({ code, name, token }, ack) => {
      try {
        const session = await getSession("code=$1 AND status='live'", String(code).trim());
        if (!session) return ack?.({ error: 'Código no válido o sesión finalizada' });

        // Reutiliza el participante si ya tiene token (reconexión)
        let participant = null;
        if (token) {
          const { rows } = await q(
            'SELECT * FROM participants WHERE token=$1 AND session_id=$2', [token, session.id]);
          participant = rows[0] || null;
        }
        if (!participant) {
          const newToken = crypto.randomUUID();
          const { rows } = await q(
            'INSERT INTO participants (session_id, token, name) VALUES ($1,$2,$3) RETURNING *',
            [session.id, newToken, (name || 'Anónimo').slice(0, 40)]);
          participant = rows[0];
        }

        socket.data = { role: 'participant', sessionId: session.id, participantId: participant.id };
        socket.join(`session:${session.id}`);

        const slides = await getSlides(session.presentation_id);
        const slide = slides[session.current_slide] || null;

        // ¿Ya respondió este slide?
        let answered = false;
        if (slide) {
          const { rows } = await q(
            'SELECT 1 FROM responses WHERE session_id=$1 AND slide_id=$2 AND participant_id=$3 LIMIT 1',
            [session.id, slide.id, participant.id]);
          answered = rows.length > 0 && !MULTI_RESPONSE_TYPES.has(slide.type);
        }

        io.to(`session:${session.id}`).emit('participants:update',
          { count: await participantCount(io, session.id) });

        ack?.({
          token: participant.token,
          session: { id: session.id, code: session.code, currentSlide: session.current_slide },
          slide, index: session.current_slide, total: slides.length, answered,
          results: slide?.type === 'qa' ? await getResults(session, slide) : null,
        });
      } catch (e) { ack?.({ error: e.message }); }
    });

    socket.on('participant:submit', async ({ slideId, payload }, ack) => {
      try {
        const { sessionId, participantId } = socket.data;
        if (!sessionId || !participantId) return ack?.({ error: 'No estás en una sesión' });

        const session = await getSession("id=$1 AND status='live'", sessionId);
        if (!session) return ack?.({ error: 'La sesión ya terminó' });

        const { rows: slideRows } = await q('SELECT * FROM slides WHERE id=$1', [slideId]);
        const slide = slideRows[0];
        if (!slide) return ack?.({ error: 'Slide no encontrado' });

        // Upsert salvo en tipos multi-respuesta (Q&A)
        if (MULTI_RESPONSE_TYPES.has(slide.type)) {
          await q(
            'INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES ($1,$2,$3,$4)',
            [sessionId, slideId, participantId, payload]);
        } else {
          const { rows } = await q(
            'SELECT id FROM responses WHERE session_id=$1 AND slide_id=$2 AND participant_id=$3',
            [sessionId, slideId, participantId]);
          if (rows.length) {
            await q('UPDATE responses SET payload=$1, created_at=now() WHERE id=$2',
              [payload, rows[0].id]);
          } else {
            await q(
              'INSERT INTO responses (session_id, slide_id, participant_id, payload) VALUES ($1,$2,$3,$4)',
              [sessionId, slideId, participantId, payload]);
          }
        }

        // Puntuación de quiz
        let earned = null;
        if (QUIZ_TYPES.has(slide.type)) {
          const timer = quizTimers.get(sessionId);
          const elapsed = timer && timer.slideId === slide.id
            ? Date.now() - timer.startedAt : (slide.config.timeLimit ?? 30) * 1000;
          const correct = isQuizCorrect(slide, payload);
          earned = quizScore(correct, elapsed, timer?.timeLimit ?? slide.config.timeLimit ?? 30);
          if (earned > 0) {
            await q('UPDATE participants SET score = score + $1 WHERE id=$2', [earned, participantId]);
          }
        }

        // Difunde resultados actualizados a toda la sala
        const results = await getResults(session, slide);
        io.to(`session:${sessionId}`).emit('results:update', { slideId, results });

        ack?.({ ok: true, earned });
      } catch (e) { ack?.({ error: e.message }); }
    });

    socket.on('disconnect', async () => {
      const { sessionId, role } = socket.data || {};
      if (sessionId && role === 'participant') {
        io.to(`session:${sessionId}`).emit('participants:update',
          { count: await participantCount(io, sessionId) });
      }
    });
  });
}
