// Crea las tablas: npm run db:init
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { pool } from './db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

try {
  await pool.query(sql);
  console.log('✅ Esquema creado/actualizado correctamente');
} catch (err) {
  console.error('❌ Error creando el esquema:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
