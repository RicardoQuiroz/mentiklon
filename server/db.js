import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL ||
    'postgres://menti:menti@localhost:5432/mentimeter_clone',
});

export const q = (text, params) => pool.query(text, params);
