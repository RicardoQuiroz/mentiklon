-- ════════════════════════════════════════════════════════════════
-- MENTIKLON · Esquema para Supabase
-- Pega este script completo en: SQL Editor → New query → Run
-- ════════════════════════════════════════════════════════════════

-- Todas las tablas viven en un esquema propio "mentiklon" para poder
-- compartir el proyecto de Supabase con otras apps sin mezclar tablas.
-- ⚠ Después de ejecutarlo: Settings → Data API → Exposed schemas → añadir "mentiklon".
CREATE SCHEMA IF NOT EXISTS mentiklon;
SET search_path TO mentiklon;

-- ── Tablas ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS presentations (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT NOT NULL DEFAULT 'Presentación sin título',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS slides (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  presentation_id  BIGINT NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  position         INT NOT NULL DEFAULT 0,
  type             TEXT NOT NULL,
  config           JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_slides_pres ON slides(presentation_id, position);

-- Una "sesión" = una ejecución en vivo de la presentación
CREATE TABLE IF NOT EXISTS sessions (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  presentation_id  BIGINT NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  code             TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'live',   -- live | ended
  current_slide    INT NOT NULL DEFAULT 0,
  quiz_state       JSONB,                          -- {slideId, startedAt, timeLimit}
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at         TIMESTAMPTZ
);
-- El código de 6 dígitos es único solo entre sesiones EN VIVO
CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_code_live
  ON sessions(code) WHERE status = 'live';
CREATE INDEX IF NOT EXISTS idx_sessions_pres ON sessions(presentation_id);

CREATE TABLE IF NOT EXISTS participants (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id  BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL DEFAULT 'Anónimo',
  score       INT NOT NULL DEFAULT 0,
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_participants_session ON participants(session_id);

CREATE TABLE IF NOT EXISTS responses (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id      BIGINT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  slide_id        BIGINT NOT NULL REFERENCES slides(id) ON DELETE CASCADE,
  participant_id  BIGINT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  payload         JSONB NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_responses_session_slide ON responses(session_id, slide_id);

-- ── Seguridad (RLS) ──────────────────────────────────────────────
-- Supabase exige Row Level Security. Para esta app demo se permite
-- acceso total con la clave "anon" (la que va en el frontend).
-- ⚠ Para producción deberías restringir escrituras con auth.
-- Permisos explícitos para la API (los proyectos nuevos ya no los dan por defecto)
GRANT USAGE ON SCHEMA mentiklon TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON presentations, slides, sessions, participants, responses TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA mentiklon TO anon, authenticated;

ALTER TABLE presentations ENABLE ROW LEVEL SECURITY;
ALTER TABLE slides        ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE participants  ENABLE ROW LEVEL SECURITY;
ALTER TABLE responses     ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS acceso_total ON presentations;
DROP POLICY IF EXISTS acceso_total ON slides;
DROP POLICY IF EXISTS acceso_total ON sessions;
DROP POLICY IF EXISTS acceso_total ON participants;
DROP POLICY IF EXISTS acceso_total ON responses;

CREATE POLICY acceso_total ON presentations FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY acceso_total ON slides        FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY acceso_total ON sessions      FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY acceso_total ON participants  FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY acceso_total ON responses     FOR ALL USING (true) WITH CHECK (true);

-- ── Tiempo real ──────────────────────────────────────────────────
-- Publica los cambios de estas tablas por websocket (Supabase Realtime):
-- así el presentador ve los votos llegar en vivo y los participantes
-- detectan el cambio de slide al instante.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sessions', 'participants', 'responses'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                   WHERE pubname = 'supabase_realtime' AND schemaname = 'mentiklon' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE mentiklon.%I', t);
    END IF;
  END LOOP;
END $$;
