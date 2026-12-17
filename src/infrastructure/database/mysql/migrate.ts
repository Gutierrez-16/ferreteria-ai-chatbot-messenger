import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { ConfigSingleton } from '../../config/env.config.js';
import { LoggerSingleton } from '../../logging/pino.logger.js';
import { MySQLPoolSingleton } from './mysql-connection.singleton.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(): Promise<void> {
  const cfg = ConfigSingleton.getInstance();
  const logger = LoggerSingleton.getInstance();

  // Asegurar que la base de datos exista si el usuario tiene permisos
  try {
    const isLocalLoopback = cfg.DB_HOST === '127.0.0.1' || cfg.DB_HOST === 'localhost';
    const bootstrapConn = await mysql.createConnection({
      host: cfg.DB_HOST,
      port: cfg.DB_PORT,
      user: cfg.DB_USER,
      password: cfg.DB_PASSWORD,
      allowPublicKeyRetrieval: isLocalLoopback,
    });
    await bootstrapConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${cfg.DB_NAME.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await bootstrapConn.end();
  } catch {
    // Si el usuario no tiene privilegio CREATE DATABASE global, asumimos que la DB ya existe
  }

  const candidatePaths = [
    path.resolve(__dirname, 'sql', '001_schema.sql'),
    path.resolve(process.cwd(), 'src', 'infrastructure', 'database', 'mysql', 'sql', '001_schema.sql'),
  ];

  let rawSql = '';
  for (const candidate of candidatePaths) {
    try {
      rawSql = await fs.readFile(candidate, 'utf8');
      break;
    } catch {
      // Try next candidate path
    }
  }
  if (!rawSql) {
    throw new Error(`No se encontró 001_schema.sql en: ${candidatePaths.join(', ')}`);
  }

  const cleanedSql = rawSql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  const statements = cleanedSql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const pool = MySQLPoolSingleton.getPool();
  for (const statement of statements) {
    await pool.query(statement);
  }

  logger.info({ statementsExecuted: statements.length, db: cfg.DB_NAME }, 'Migraciones MySQL aplicadas');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(async () => {
      await MySQLPoolSingleton.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Error ejecutando migraciones MySQL:', err);
      await MySQLPoolSingleton.close();
      process.exit(1);
    });
}
