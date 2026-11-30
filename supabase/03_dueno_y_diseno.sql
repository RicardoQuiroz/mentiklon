-- ════════════════════════════════════════════════════════════════
-- MENTIKLON · Migración 3: acceso del dueño, diseño y archivos
-- Ejecutar DESPUÉS de 01_schema.sql (y 02_seed.sql si se usó).
--  · Solo el dueño (usuario de Supabase Auth registrado en
--    mentiklon.owners) puede crear/editar/borrar presentaciones,
--    abrir sesiones en vivo y ver el historial.
--  · Los participantes (anónimos) solo pueden unirse a una sesión
--    EN VIVO, ver sus slides y responder.
--  · Añade el tema visual por presentación y un bucket de Storage
--    para subir imágenes, audio y video.
-- ════════════════════════════════════════════════════════════════
SET search_path TO mentiklon;

-- ── Tema visual de cada presentación ─────────────────────────────
ALTER TABLE presentations ADD COLUMN IF NOT EXISTS theme JSONB NOT NULL DEFAULT '{}';

-- ── Dueño ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS owners (
  user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE owners ENABLE ROW LEVEL SECURITY;   -- sin políticas: nadie la lee por la API
REVOKE ALL ON owners FROM anon, authenticated;

CREATE OR REPLACE FUNCTION mentiklon.is_owner() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM mentiklon.owners WHERE user_id = auth.uid());
$$;

-- El primer usuario que inicia sesión queda como dueño; después ya no
-- se aceptan más dueños (para cambiarlo: borrar la fila de owners).
CREATE OR REPLACE FUNCTION mentiklon.claim_ownership() RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN FALSE; END IF;
  LOCK TABLE mentiklon.owners IN SHARE ROW EXCLUSIVE MODE;
  IF NOT EXISTS (SELECT 1 FROM mentiklon.owners) THEN
    INSERT INTO mentiklon.owners (user_id) VALUES (auth.uid());
  END IF;
  RETURN EXISTS (SELECT 1 FROM mentiklon.owners WHERE user_id = auth.uid());
END $$;

-- Suma puntos del quiz solo si el token del participante coincide
CREATE OR REPLACE FUNCTION mentiklon.add_score(p_participant BIGINT, p_token TEXT, p_points INT)
RETURNS INT LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE mentiklon.participants p
     SET score = p.score + LEAST(GREATEST(p_points, 0), 1000)
   WHERE p.id = p_participant AND p.token = p_token
     AND EXISTS (SELECT 1 FROM mentiklon.sessions s WHERE s.id = p.session_id AND s.status = 'live')
  RETURNING p.score;
$$;

REVOKE EXECUTE ON FUNCTION mentiklon.is_owner(), mentiklon.claim_ownership(),
  mentiklon.add_score(BIGINT, TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mentiklon.is_owner(), mentiklon.add_score(BIGINT, TEXT, INT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION mentiklon.claim_ownership() TO authenticated;

-- ¿La presentación tiene una sesión en vivo? (para que los participantes vean sus slides)
CREATE OR REPLACE FUNCTION mentiklon.is_live_presentation(p_id BIGINT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM mentiklon.sessions WHERE presentation_id = p_id AND status = 'live');
$$;
CREATE OR REPLACE FUNCTION mentiklon.is_live_session(p_id BIGINT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM mentiklon.sessions WHERE id = p_id AND status = 'live');
$$;
REVOKE EXECUTE ON FUNCTION mentiklon.is_live_presentation(BIGINT), mentiklon.is_live_session(BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mentiklon.is_live_presentation(BIGINT), mentiklon.is_live_session(BIGINT) TO anon, authenticated;

-- ── Políticas (reemplazan el acceso total de la versión demo) ─────
DO $$
DECLARE t TEXT; p RECORD;
BEGIN
  FOR p IN SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'mentiklon' LOOP
    EXECUTE format('DROP POLICY %I ON mentiklon.%I', p.policyname, p.tablename);
  END LOOP;
END $$;

-- presentaciones y slides: el dueño todo; el público solo si hay sesión en vivo
CREATE POLICY leer ON presentations FOR SELECT
  USING (mentiklon.is_owner() OR mentiklon.is_live_presentation(id));
CREATE POLICY dueno_escribe ON presentations FOR ALL
  USING (mentiklon.is_owner()) WITH CHECK (mentiklon.is_owner());

CREATE POLICY leer ON slides FOR SELECT
  USING (mentiklon.is_owner() OR mentiklon.is_live_presentation(presentation_id));
CREATE POLICY dueno_escribe ON slides FOR ALL
  USING (mentiklon.is_owner()) WITH CHECK (mentiklon.is_owner());

-- sesiones: lectura pública (código, slide actual y estado; los
-- participantes necesitan recibir por tiempo real el aviso de "finalizada")
CREATE POLICY leer ON sessions FOR SELECT USING (TRUE);
CREATE POLICY dueno_escribe ON sessions FOR ALL
  USING (mentiklon.is_owner()) WITH CHECK (mentiklon.is_owner());

-- participantes: se unen a sesiones en vivo; el dueño gestiona
CREATE POLICY leer ON participants FOR SELECT
  USING (mentiklon.is_owner() OR mentiklon.is_live_session(session_id));
CREATE POLICY unirse ON participants FOR INSERT
  WITH CHECK (mentiklon.is_live_session(session_id) AND score = 0);
CREATE POLICY dueno_modifica ON participants FOR UPDATE
  USING (mentiklon.is_owner()) WITH CHECK (mentiklon.is_owner());
CREATE POLICY dueno_borra ON participants FOR DELETE
  USING (mentiklon.is_owner());

-- respuestas: se envían/cambian mientras la sesión está en vivo
CREATE POLICY leer ON responses FOR SELECT
  USING (mentiklon.is_owner() OR mentiklon.is_live_session(session_id));
CREATE POLICY responder ON responses FOR INSERT
  WITH CHECK (mentiklon.is_live_session(session_id));
CREATE POLICY cambiar_respuesta ON responses FOR UPDATE
  USING (mentiklon.is_live_session(session_id)) WITH CHECK (mentiklon.is_live_session(session_id));
CREATE POLICY dueno_borra ON responses FOR DELETE
  USING (mentiklon.is_owner());

-- ── Archivos (imágenes, audio, video) ─────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('mentiklon-media', 'mentiklon-media', TRUE, 20971520,
        ARRAY['image/*', 'audio/*', 'video/*'])
ON CONFLICT (id) DO UPDATE SET public = TRUE, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "mentiklon_media_subir" ON storage.objects;
DROP POLICY IF EXISTS "mentiklon_media_cambiar" ON storage.objects;
DROP POLICY IF EXISTS "mentiklon_media_borrar" ON storage.objects;
DROP POLICY IF EXISTS "mentiklon_media_listar" ON storage.objects;
CREATE POLICY "mentiklon_media_listar" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'mentiklon-media' AND mentiklon.is_owner());
CREATE POLICY "mentiklon_media_subir" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'mentiklon-media' AND mentiklon.is_owner());
CREATE POLICY "mentiklon_media_cambiar" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'mentiklon-media' AND mentiklon.is_owner());
CREATE POLICY "mentiklon_media_borrar" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'mentiklon-media' AND mentiklon.is_owner());

SELECT tablename, policyname, cmd FROM pg_policies WHERE schemaname = 'mentiklon' ORDER BY 1, 2;
