-- Esquema del clon de Mentimeter
CREATE TABLE IF NOT EXISTS presentations (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL DEFAULT 'Presentación sin título',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS slides (
  id               SERIAL PRIMARY KEY,
  presentation_id  INT NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  position         INT NOT NULL DEFAULT 0,
  type             TEXT NOT NULL,
  config           JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_slides_pres ON slides(presentation_id, position);

-- Una "sesión" = una ejecución en vivo de la presentación (con su código de acceso)
CREATE TABLE IF NOT EXISTS sessions (
  id               SERIAL PRIMARY KEY,
  presentation_id  INT NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  code             TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'live',   -- live | ended
  current_slide    INT NOT NULL DEFAULT 0,
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at         TIMESTAMPTZ
);
-- El código debe ser único solo entre sesiones activas
CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_code_live ON sessions(code) WHERE status = 'live';
CREATE INDEX IF NOT EXISTS idx_sessions_pres ON sessions(presentation_id);

CREATE TABLE IF NOT EXISTS participants (
  id          SERIAL PRIMARY KEY,
  session_id  INT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL DEFAULT 'Anónimo',
  score       INT NOT NULL DEFAULT 0,
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_participants_session ON participants(session_id);

CREATE TABLE IF NOT EXISTS responses (
  id              SERIAL PRIMARY KEY,
  session_id      INT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  slide_id        INT NOT NULL REFERENCES slides(id) ON DELETE CASCADE,
  participant_id  INT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  payload         JSONB NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_responses_session_slide ON responses(session_id, slide_id);
