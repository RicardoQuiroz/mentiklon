-- ════════════════════════════════════════════════════════════════
-- MENTIKLON · Migración 6: color de fondo de cada tarjeta del panel
-- Ejecutar DESPUÉS de 05_etiquetas_e_incrustar.sql.
-- Guarda un color hexadecimal (#rrggbb) o NULL para el color normal.
-- Las políticas existentes ya cubren la columna nueva.
-- ════════════════════════════════════════════════════════════════
ALTER TABLE mentiklon.presentations
  ADD COLUMN IF NOT EXISTS card_color TEXT
  CHECK (card_color IS NULL OR card_color ~ '^#[0-9a-fA-F]{6}$');

NOTIFY pgrst, 'reload schema';

SELECT column_name, data_type
  FROM information_schema.columns
 WHERE table_schema = 'mentiklon' AND table_name = 'presentations'
 ORDER BY ordinal_position;
