# Mentiklon — clon de Mentimeter

Presentaciones interactivas con votación en tiempo real: panel de creación, presentación en vivo con código + QR, votación desde el celular y historial de sesiones persistido en PostgreSQL.

> **¿Sin servidor propio?** Hay una segunda versión 100% estática en `docs/` que funciona con **Supabase + GitHub Pages** (sin Node ni Docker). Ver **INSTRUCCIONES-SUPABASE.md**. El resto de este README describe la versión con servidor Node propio.

## Novedades de la versión estática (`docs/`)

- **Acceso solo para el dueño** (Supabase Auth): las páginas de gestión piden iniciar sesión; votar sigue siendo público.
- **Modo oscuro** de la interfaz (botón 🌙/☀️, se recuerda por navegador).
- **Imágenes, audio, video y YouTube** en preguntas y opciones (URL o subida a Supabase Storage).
- **Vista previa en vivo** en el editor con datos de ejemplo y el tipo de gráfico elegido.
- **Diseño por presentación**: temas, colores de fondo/texto/acento, imagen de fondo, tipo y tamaño de letra.
- **Enlace directo con el código** (`join.html?code=123456`) para copiar y pegar; el QR usa el mismo enlace.

## Cómo funciona la arquitectura

El sistema replica el flujo de Mentimeter con tres piezas:

**1. Panel de creación (frontend + API REST).** El editor (`/edit/:id`) guarda cada slide como una fila en la tabla `slides` con un campo `config` JSONB. Cada tipo de pregunta (opción múltiple, nube de palabras, quiz, matriz 2x2, etc.) es solo una configuración distinta dentro de ese JSON, lo que permite añadir tipos nuevos sin tocar el esquema. El guardado es automático con debounce vía `PUT /api/slides/:id`.

**2. Tiempo real (Socket.IO).** Al presentar se crea una **sesión** con un código de 6 dígitos. Presentador y participantes se unen a una sala de Socket.IO (`session:<id>`). Cuando un participante vota, el servidor: persiste la respuesta en `responses` (upsert: cambiar el voto no duplica), la agrega en memoria con `server/aggregate.js` según el tipo de slide, y difunde el resultado agregado a toda la sala con `results:update`. El presentador ve las barras crecer al instante sin recargar. Los cambios de slide se difunden con `slide:changed` para que el celular de cada participante muestre la pregunta activa.

**3. Persistencia e historial (PostgreSQL).** Cada ejecución en vivo queda registrada: sesión, participantes y todas las respuestas con timestamp. El historial (`/history/:id`) lista las sesiones pasadas y reconstruye los resultados con la misma función de agregación que se usa en vivo (`GET /api/sessions/:id/results`).

```
Editor ──REST──▶ Express ──▶ PostgreSQL (presentations, slides)
                    │
Presentador ◀─Socket.IO─▶ Servidor ◀─Socket.IO─▶ Participantes
 (código+QR,        │  (salas por sesión,           (votan por tipo
  gráficos en vivo) │   agregación, puntos)          de pregunta)
                    ▼
              PostgreSQL (sessions, participants, responses) ──▶ Historial
```

## Tipos de pregunta incluidos

- **Populares:** opción múltiple (barras / dona / pastel / puntos), nube de palabras, respuesta abierta (bocadillos / cuadrícula fluida / una por una), escalas (sliders / gráfico de araña), ranking, preguntas y respuestas (Q&A con upvotes).
- **Quiz de competencia:** seleccionar respuesta, escribir respuesta (con tiempo límite y puntos por rapidez, estilo Kahoot) y tabla de clasificación.
- **Avanzadas:** 100 puntos, matriz 2x2, adivina el número, pin en la imagen y formulario rápido.

## Puesta en marcha

Requisitos: Node.js 18+ y PostgreSQL (o Docker).

```bash
# 1. Base de datos (opción A: Docker)
docker compose up -d

# (opción B: PostgreSQL propio) crea la BD y el usuario:
#   CREATE USER menti WITH PASSWORD 'menti';
#   CREATE DATABASE mentimeter_clone OWNER menti;

# 2. Configuración
copy .env.example .env    # (Windows; en Linux/Mac: cp)

# 3. Dependencias y esquema
npm install
npm run db:init

# 4. Arrancar
npm start                 # http://localhost:3000
```

Para que los participantes voten desde el celular deben estar en la misma red: entra con la IP local de tu PC (ej. `http://192.168.1.20:3000/join`) o escaneando el QR que aparece en la pantalla del presentador.

## Flujo de uso

1. En `http://localhost:3000` crea una presentación y agrega slides en el editor.
2. Pulsa **▶ Presentar**: se abre la vista de presentación con el código y el QR.
3. Los participantes entran en `/join`, escriben el código y votan; los resultados aparecen en vivo.
4. En los slides de quiz, pulsa **▶ Iniciar pregunta** para arrancar el countdown; responder más rápido da más puntos.
5. Al pulsar **Finalizar sesión**, todo queda en el **Historial**, donde puedes revisar los resultados de cada sesión pasada.

## Pruebas

Con el servidor corriendo y la base de datos activa:

```bash
node test/e2e.mjs
```

Simula un presentador y tres participantes por Socket.IO y verifica: creación por API, agregación en vivo, cambio de voto (upsert), puntuación del quiz, leaderboard, rechazo de códigos inválidos y persistencia del historial (23 comprobaciones).

## Estructura

```
server/
  index.js      Express + Socket.IO + rutas de páginas
  routes.js     API REST (presentaciones, slides, sesiones, historial)
  sockets.js    Eventos en tiempo real y puntuación de quiz
  aggregate.js  Agregación de respuestas por tipo de slide
  db.js         Pool de PostgreSQL
  schema.sql    Esquema (5 tablas)
public/
  index.html    Dashboard
  edit.html     + js/editor.js    Panel de creación
  present.html  + js/present.js   Vista del presentador (Chart.js, wordcloud2, QR)
  join.html     + js/join.js      Votación del participante
  history.html  + js/history.js   Historial de sesiones
  js/types.js   Registro de tipos de slide (catálogo + defaults)
```
