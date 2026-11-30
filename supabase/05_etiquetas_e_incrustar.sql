-- ════════════════════════════════════════════════════════════════
-- MENTIKLON · Migración 5: etiquetas e incrustación (iframe en un LMS)
-- Ejecutar DESPUÉS de 04_fijar.sql.
--  · tags: etiquetas/categorías de cada presentación (solo las ve el dueño).
--  · embed_enabled + embed_token: permite incrustar la presentación
--    (p. ej. en Moodle) con un enlace secreto. Mientras no haya sesión en
--    vivo, el iframe muestra una sala de espera; cuando el dueño pulsa
--    "Presentar", pasa solo a la pantalla de votación.
-- ════════════════════════════════════════════════════════════════
ALTER TABLE mentiklon.presentations
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS embed_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS embed_token UUID NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS idx_presentations_embed_token
  ON mentiklon.presentations(embed_token);

-- Datos públicos de una presentación incrustada: solo lo necesario para la
-- sala de espera (nunca respuestas correctas ni configuración completa).
CREATE OR REPLACE FUNCTION mentiklon.embed_info(p_token UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', p.id,
    'name', p.name,
    'theme', p.theme,
    'slides', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('type', s.type, 'question', s.config->>'question')
                       ORDER BY s.position)
        FROM mentiklon.slides s WHERE s.presentation_id = p.id), '[]'::jsonb),
    'live_code', (
      SELECT se.code FROM mentiklon.sessions se
       WHERE se.presentation_id = p.id AND se.status = 'live'
       ORDER BY se.started_at DESC LIMIT 1)
  )
  FROM mentiklon.presentations p
  WHERE p.embed_token = p_token AND p.embed_enabled;
$$;
REVOKE EXECUTE ON FUNCTION mentiklon.embed_info(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mentiklon.embed_info(UUID) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

SELECT column_name, data_type FROM information_schema.columns
 WHERE table_schema = 'mentiklon' AND table_name = 'presentations' ORDER BY ordinal_position;
