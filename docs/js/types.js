// Registro de tipos de slide: catálogo, configuración por defecto y
// campos del panel de edición. Compartido por editor, presentador y votación.

export const TYPE_GROUPS = [
  {
    group: 'Preguntas populares',
    types: ['choice', 'wordcloud', 'open', 'scales', 'ranking', 'qa'],
  },
  {
    group: 'Cuestionario de competencia',
    types: ['quiz_select', 'quiz_type', 'leaderboard'],
  },
  {
    group: 'Preguntas avanzadas',
    types: ['points100', 'grid2x2', 'guess', 'pin', 'form'],
  },
];

export const TYPES = {
  choice: {
    label: 'Opción múltiple',
    icon: '📊',
    defaults: {
      question: '¿Cuál prefieres?',
      options: ['Opción A', 'Opción B', 'Opción C'],
      chart: 'bars',           // bars | donut | pie | dots
      multiple: false,
    },
  },
  wordcloud: {
    label: 'Nube de palabras',
    icon: '☁️',
    defaults: {
      question: 'Describe esto en una palabra',
      entries: 3,              // cuántas palabras por participante
    },
  },
  open: {
    label: 'Respuesta abierta',
    icon: '💬',
    defaults: {
      question: '¿Qué opinas?',
      layout: 'bubbles',       // bubbles | grid | onebyone
    },
  },
  scales: {
    label: 'Escalas',
    icon: '📏',
    defaults: {
      question: 'Valora las siguientes afirmaciones',
      statements: ['Afirmación 1', 'Afirmación 2'],
      min: 1, max: 5,
      display: 'sliders',      // sliders | spider
    },
  },
  ranking: {
    label: 'Ranking',
    icon: '🏅',
    defaults: {
      question: 'Ordena por preferencia',
      items: ['Elemento 1', 'Elemento 2', 'Elemento 3'],
    },
  },
  qa: {
    label: 'Preguntas y respuestas',
    icon: '❓',
    defaults: { question: 'Envía tus preguntas' },
  },
  quiz_select: {
    label: 'Quiz: seleccionar respuesta',
    icon: '✅',
    defaults: {
      question: '¿Cuál es la respuesta correcta?',
      options: ['Respuesta A', 'Respuesta B', 'Respuesta C'],
      correct: 0,
      timeLimit: 30,
    },
  },
  quiz_type: {
    label: 'Quiz: escribir respuesta',
    icon: '⌨️',
    defaults: {
      question: 'Escribe la respuesta correcta',
      answers: ['respuesta'],
      timeLimit: 30,
    },
  },
  leaderboard: {
    label: 'Tabla de clasificación',
    icon: '🏆',
    defaults: { question: 'Clasificación', top: 10 },
  },
  points100: {
    label: '100 puntos',
    icon: '💯',
    defaults: {
      question: 'Reparte 100 puntos',
      options: ['Opción A', 'Opción B', 'Opción C'],
    },
  },
  grid2x2: {
    label: 'Matriz 2x2',
    icon: '🔲',
    defaults: {
      question: 'Ubica cada opción en la matriz',
      options: ['Opción A', 'Opción B'],
      xLabel: 'Importancia', yLabel: 'Urgencia',
      min: 0, max: 10,
    },
  },
  guess: {
    label: 'Adivina el número',
    icon: '🎯',
    defaults: {
      question: '¿Cuánto crees que es?',
      correct: 42,
      min: 0, max: 100,
    },
  },
  pin: {
    label: 'Pin en la imagen',
    icon: '📍',
    defaults: {
      question: 'Marca un punto en la imagen',
      image: '',               // URL de la imagen
    },
  },
  form: {
    label: 'Formulario rápido',
    icon: '📝',
    defaults: {
      question: 'Completa el formulario',
      fields: ['Nombre', 'Comentario'],
    },
  },
};

export function newSlideConfig(type) {
  return JSON.parse(JSON.stringify(TYPES[type].defaults));
}

// Tipos de visualización elegibles (se muestran justo después del tipo de slide)
export const VISUALIZATIONS = {
  choice: {
    key: 'chart',
    options: [['bars', 'Barras', '📊'], ['donut', 'Dona', '🍩'], ['pie', 'Pastel', '🥧'], ['dots', 'Puntos', '⚪']],
  },
  scales: {
    key: 'display',
    options: [['sliders', 'Líneas', '📏'], ['spider', 'Araña', '🕸️']],
  },
  open: {
    key: 'layout',
    options: [['bubbles', 'Bocadillos', '💬'], ['grid', 'Cuadrícula', '🧱'], ['onebyone', 'Una por una', '1️⃣']],
  },
};

// Listas cuyas opciones admiten imagen/audio/video (clave del array de medios paralelo)
export const OPTION_MEDIA = {
  choice: ['options', 'optionMedia'],
  quiz_select: ['options', 'optionMedia'],
  points100: ['options', 'optionMedia'],
  ranking: ['items', 'itemMedia'],
};
