// Agregación de respuestas por tipo de slide.
// Recibe el slide, sus respuestas y los participantes de la sesión;
// devuelve el objeto "results" que consumen el presentador y el historial.

export function aggregate(slide, responses, participants = []) {
  const cfg = slide.config || {};
  const fn = AGGREGATORS[slide.type];
  if (!fn) return { count: responses.length };
  return fn(cfg, responses, participants);
}

const norm = (s) => String(s ?? '').trim();

const AGGREGATORS = {
  // ── Opción múltiple: barras | dona | pastel | puntos ──────────────
  choice(cfg, responses) {
    const options = cfg.options || [];
    const counts = options.map(() => 0);
    for (const r of responses) {
      const sel = Array.isArray(r.payload.selected) ? r.payload.selected : [r.payload.selected];
      for (const i of sel) if (counts[i] !== undefined) counts[i]++;
    }
    return { kind: 'choice', options, counts, total: responses.length, chart: cfg.chart || 'bars' };
  },

  // ── Nube de palabras ──────────────────────────────────────────────
  wordcloud(cfg, responses) {
    const freq = {};
    for (const r of responses) {
      for (const w of r.payload.words || []) {
        const key = norm(w).toLowerCase();
        if (key) freq[key] = (freq[key] || 0) + 1;
      }
    }
    const words = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 100);
    return { kind: 'wordcloud', words, total: responses.length };
  },

  // ── Respuesta abierta: bocadillos | cuadrícula | una por una ─────
  open(cfg, responses) {
    const entries = responses
      .map((r) => ({ text: norm(r.payload.text), name: r.participant_name || 'Anónimo', at: r.created_at }))
      .filter((e) => e.text);
    return { kind: 'open', entries, layout: cfg.layout || 'bubbles', total: entries.length };
  },

  // ── Escalas: sliders (promedios) | araña/radar ───────────────────
  scales(cfg, responses) {
    const statements = cfg.statements || [];
    const min = cfg.min ?? 1, max = cfg.max ?? 5;
    const sums = statements.map(() => 0);
    const ns = statements.map(() => 0);
    for (const r of responses) {
      (r.payload.values || []).forEach((v, i) => {
        if (i < statements.length && typeof v === 'number') { sums[i] += v; ns[i]++; }
      });
    }
    const averages = sums.map((s, i) => (ns[i] ? +(s / ns[i]).toFixed(2) : null));
    return { kind: 'scales', statements, averages, min, max, display: cfg.display || 'sliders', total: responses.length };
  },

  // ── Ranking: posición promedio (menor = mejor) ───────────────────
  ranking(cfg, responses) {
    const items = cfg.items || [];
    const sums = items.map(() => 0);
    let n = 0;
    for (const r of responses) {
      const order = r.payload.order; // array de índices en el orden elegido
      if (!Array.isArray(order)) continue;
      n++;
      order.forEach((itemIdx, pos) => { if (sums[itemIdx] !== undefined) sums[itemIdx] += pos + 1; });
    }
    const ranked = items
      .map((label, i) => ({ label, index: i, avg: n ? +(sums[i] / n).toFixed(2) : null }))
      .sort((a, b) => (a.avg ?? Infinity) - (b.avg ?? Infinity));
    return { kind: 'ranking', ranked, total: n };
  },

  // ── Q&A: preguntas del público con votos a favor ─────────────────
  qa(cfg, responses) {
    const questions = [];
    const upvotes = {};
    for (const r of responses) {
      if (r.payload.kind === 'upvote') {
        upvotes[r.payload.qid] = (upvotes[r.payload.qid] || 0) + 1;
      } else if (norm(r.payload.text)) {
        questions.push({ id: r.id, text: norm(r.payload.text), name: r.participant_name || 'Anónimo', at: r.created_at });
      }
    }
    for (const question of questions) question.upvotes = upvotes[question.id] || 0;
    questions.sort((a, b) => b.upvotes - a.upvotes);
    return { kind: 'qa', questions, total: questions.length };
  },

  // ── Quiz: seleccionar respuesta ──────────────────────────────────
  quiz_select(cfg, responses) {
    const options = cfg.options || [];
    const counts = options.map(() => 0);
    for (const r of responses) {
      const i = r.payload.selected;
      if (counts[i] !== undefined) counts[i]++;
    }
    return { kind: 'quiz_select', options, counts, correct: cfg.correct ?? 0, total: responses.length };
  },

  // ── Quiz: escribir respuesta ─────────────────────────────────────
  quiz_type(cfg, responses) {
    const accepted = (cfg.answers || []).map((a) => norm(a).toLowerCase());
    const answers = responses.map((r) => {
      const text = norm(r.payload.text);
      return { text, name: r.participant_name || 'Anónimo', correct: accepted.includes(text.toLowerCase()) };
    });
    const nCorrect = answers.filter((a) => a.correct).length;
    return { kind: 'quiz_type', answers, accepted: cfg.answers || [], nCorrect, total: answers.length };
  },

  // ── Tabla de clasificación ───────────────────────────────────────
  leaderboard(cfg, _responses, participants) {
    const board = participants
      .filter((p) => p.score > 0 || participants.length <= 50)
      .sort((a, b) => b.score - a.score)
      .slice(0, cfg.top || 10)
      .map((p, i) => ({ rank: i + 1, name: p.name, score: p.score }));
    return { kind: 'leaderboard', board, total: participants.length };
  },

  // ── 100 puntos: distribuir puntos entre opciones ─────────────────
  points100(cfg, responses) {
    const options = cfg.options || [];
    const sums = options.map(() => 0);
    let n = 0;
    for (const r of responses) {
      const pts = r.payload.points;
      if (!Array.isArray(pts)) continue;
      n++;
      pts.forEach((p, i) => { if (sums[i] !== undefined) sums[i] += Number(p) || 0; });
    }
    const averages = sums.map((s) => (n ? +(s / n).toFixed(1) : 0));
    return { kind: 'points100', options, averages, total: n };
  },

  // ── Matriz 2x2: promedio (x, y) por opción ───────────────────────
  grid2x2(cfg, responses) {
    const options = cfg.options || [];
    const sx = options.map(() => 0), sy = options.map(() => 0), ns = options.map(() => 0);
    for (const r of responses) {
      (r.payload.points || []).forEach((pt, i) => {
        if (i < options.length && pt && typeof pt.x === 'number') {
          sx[i] += pt.x; sy[i] += pt.y; ns[i]++;
        }
      });
    }
    const points = options.map((label, i) => ({
      label,
      x: ns[i] ? +(sx[i] / ns[i]).toFixed(2) : null,
      y: ns[i] ? +(sy[i] / ns[i]).toFixed(2) : null,
    }));
    return {
      kind: 'grid2x2', points,
      xLabel: cfg.xLabel || 'Eje X', yLabel: cfg.yLabel || 'Eje Y',
      min: cfg.min ?? 0, max: cfg.max ?? 10, total: responses.length,
    };
  },

  // ── Adivina el número ────────────────────────────────────────────
  guess(cfg, responses) {
    const values = responses.map((r) => Number(r.payload.value)).filter((v) => !Number.isNaN(v));
    const avg = values.length ? +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(2) : null;
    // histograma simple de 10 cubetas
    let histogram = [];
    if (values.length) {
      const lo = Math.min(...values), hi = Math.max(...values);
      const span = hi - lo || 1;
      const buckets = Array.from({ length: 10 }, () => 0);
      for (const v of values) buckets[Math.min(9, Math.floor(((v - lo) / span) * 10))]++;
      histogram = buckets.map((count, i) => ({
        from: +(lo + (span / 10) * i).toFixed(1),
        to: +(lo + (span / 10) * (i + 1)).toFixed(1),
        count,
      }));
    }
    return { kind: 'guess', values, avg, histogram, correct: cfg.correct ?? null, total: values.length };
  },

  // ── Pin en la imagen ─────────────────────────────────────────────
  pin(cfg, responses) {
    const pins = responses
      .map((r) => r.payload.pin)
      .filter((p) => p && typeof p.x === 'number' && typeof p.y === 'number');
    return { kind: 'pin', pins, image: cfg.image || '', total: pins.length };
  },

  // ── Formulario rápido ────────────────────────────────────────────
  form(cfg, responses) {
    const fields = cfg.fields || [];
    const submissions = responses.map((r) => ({
      name: r.participant_name || 'Anónimo',
      values: r.payload.values || [],
      at: r.created_at,
    }));
    return { kind: 'form', fields, submissions, total: submissions.length };
  },
};

// Tipos donde cada participante puede enviar varias respuestas (no se sobreescribe)
export const MULTI_RESPONSE_TYPES = new Set(['qa']);

// Tipos de quiz que otorgan puntos
export const QUIZ_TYPES = new Set(['quiz_select', 'quiz_type']);

// Calcula puntos estilo Kahoot: 1000 base, decae con el tiempo transcurrido
export function quizScore(correct, elapsedMs, timeLimitS = 30) {
  if (!correct) return 0;
  const frac = Math.min(1, Math.max(0, elapsedMs / (timeLimitS * 1000)));
  return Math.round(1000 * (1 - frac / 2));
}

// Verifica si una respuesta de quiz es correcta
export function isQuizCorrect(slide, payload) {
  const cfg = slide.config || {};
  if (slide.type === 'quiz_select') return payload.selected === (cfg.correct ?? 0);
  if (slide.type === 'quiz_type') {
    const accepted = (cfg.answers || []).map((a) => norm(a).toLowerCase());
    return accepted.includes(norm(payload.text).toLowerCase());
  }
  return false;
}
