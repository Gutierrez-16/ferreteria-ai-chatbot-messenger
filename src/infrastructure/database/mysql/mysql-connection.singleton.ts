import mysql, { type Pool } from 'mysql2/promise';
import { ConfigSingleton } from '../../config/env.config.js';

/**
 * Singleton Pattern: gestiona un único pool de conexiones MySQL eficiente y reutilizable.
 */
export class MySQLPoolSingleton {
  private static pool: Pool | null = null;

  private constructor() {}

  static getPool(): Pool {
    if (!MySQLPoolSingleton.pool) {
      const cfg = ConfigSingleton.getInstance();
      const isLocalLoopback = cfg.DB_HOST === '127.0.0.1' || cfg.DB_HOST === 'localhost';
      MySQLPoolSingleton.pool = mysql.createPool({
        host: cfg.DB_HOST,
        port: cfg.DB_PORT,
        database: cfg.DB_NAME,
        user: cfg.DB_USER,
        password: cfg.DB_PASSWORD,
        waitForConnections: true,
        connectionLimit: cfg.DB_CONNECTION_LIMIT,
        queueLimit: 0,
        charset: 'utf8mb4',
        decimalNumbers: true,
        allowPublicKeyRetrieval: isLocalLoopback,
        ...(cfg.DB_SSL ? { ssl: { rejectUnauthorized: true } } : {}),
      });
    }

    return MySQLPoolSingleton.pool;
  }

  static async ping(): Promise<boolean> {
    try {
      const pool = MySQLPoolSingleton.getPool();
      const [rows] = await pool.query('SELECT 1 AS ok');
      return Array.isArray(rows) && rows.length > 0;
    } catch {
      return false;
    }
  }

  static async close(): Promise<void> {
    if (MySQLPoolSingleton.pool) {
      await MySQLPoolSingleton.pool.end();
      MySQLPoolSingleton.pool = null;
    }
  }
}
