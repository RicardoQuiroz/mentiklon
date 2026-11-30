-- ════════════════════════════════════════════════════════════════
-- MENTIKLON · Migración 4: fijar presentaciones con una chincheta
-- Ejecutar DESPUÉS de 03_dueno_y_diseno.sql.
-- Las políticas existentes ya cubren la columna nueva (solo el dueño
-- puede modificar presentaciones).
-- ════════════════════════════════════════════════════════════════
ALTER TABLE mentiklon.presentations
  ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE;

-- PostgREST guarda el esquema en caché: avisarle de la columna nueva
NOTIFY pgrst, 'reload schema';

SELECT column_name, data_type, column_default
  FROM information_schema.columns
 WHERE table_schema = 'mentiklon' AND table_name = 'presentations'
 ORDER BY ordinal_position;
