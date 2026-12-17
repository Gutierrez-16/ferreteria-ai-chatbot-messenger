import crypto from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type {
  AuthSessionIssued,
  IAdminAuthService,
} from '../../application/ports/outbound/admin-auth.port.js';
import type { AdminSession } from '../../domain/entities/admin-user.entity.js';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../../domain/errors/domain-error.js';
import { Hs256JwtSigner } from '../security/jwt.util.js';

const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 días

interface CountRow extends RowDataPacket {
  total: number;
}

interface KeyRow extends RowDataPacket {
  key_value: string;
}

interface AdminUserRow extends RowDataPacket {
  id: number;
  username: string;
  password_hash: string;
  created_at: Date;
}

interface AdminSessionRow extends RowDataPacket {
  admin_user_id: number;
  username: string;
  expires_at: Date;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts as [string, string, string];
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashTokenId(jti: string): string {
  return crypto.createHash('sha256').update(jti, 'utf8').digest('hex');
}

export class MySQLAdminAuthService implements IAdminAuthService {
  private cachedSigningSecret: string | null = null;

  constructor(private readonly pool: Pool) {}

  private async getSigningSecret(): Promise<string> {
    if (this.cachedSigningSecret) return this.cachedSigningSecret;
    const generated = crypto.randomBytes(32).toString('hex');
    await this.pool.execute(
      'INSERT IGNORE INTO app_keys (key_name, key_value) VALUES (?, ?)',
      ['jwt_signing_secret', generated]
    );
    const [rows] = await this.pool.execute<KeyRow[]>(
      'SELECT key_value FROM app_keys WHERE key_name = ? LIMIT 1',
      ['jwt_signing_secret']
    );
    const secret = rows[0]?.key_value || generated;
    this.cachedSigningSecret = secret;
    return secret;
  }

  async hasAdmin(): Promise<boolean> {
    const [rows] = await this.pool.execute<CountRow[]>('SELECT COUNT(*) AS total FROM admin_users');
    return Number(rows[0]?.total ?? 0) > 0;
  }

  async registerFirstAdmin(username: string, password: string): Promise<AuthSessionIssued> {
    const cleanUser = username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(cleanUser)) {
      throw new ValidationError('El usuario debe tener entre 3 y 40 caracteres (letras, números, . _ -).');
    }
    if (password.length < 6 || password.length > 128) {
      throw new ValidationError('La contraseña debe tener al menos 6 caracteres.');
    }

    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [existing] = await conn.execute<CountRow[]>(
        'SELECT COUNT(*) AS total FROM admin_users FOR UPDATE'
      );
      if (Number(existing[0]?.total ?? 0) > 0) {
        throw new ForbiddenError('Ya existe una cuenta administradora registrada. Inicia sesión.');
      }

      const passwordHash = hashPassword(password);
      const [inserted] = await conn.execute<ResultSetHeader>(
        'INSERT INTO admin_users (username, password_hash) VALUES (?, ?)',
        [cleanUser, passwordHash]
      );
      const adminUserId = Number(inserted.insertId);
      await conn.commit();

      return this.issueSignedSession(adminUserId, cleanUser, new Date());
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async login(username: string, password: string): Promise<AuthSessionIssued> {
    const cleanUser = username.trim().toLowerCase();
    const [rows] = await this.pool.execute<AdminUserRow[]>(
      'SELECT id, username, password_hash, created_at FROM admin_users WHERE username = ? LIMIT 1',
      [cleanUser]
    );
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new UnauthorizedError('Usuario o contraseña incorrectos.');
    }

    return this.issueSignedSession(Number(user.id), user.username, new Date(user.created_at));
  }

  async verifyAccessToken(accessToken: string | undefined): Promise<AdminSession | null> {
    if (!accessToken || accessToken.length < 20) return null;
    const secret = await this.getSigningSecret();
    const payload = Hs256JwtSigner.verify(accessToken, secret);
    if (!payload) return null;

    const tokenHash = hashTokenId(payload.jti);
    const [rows] = await this.pool.execute<AdminSessionRow[]>(
      `SELECT s.admin_user_id, u.username, s.expires_at
       FROM admin_sessions s
       INNER JOIN admin_users u ON u.id = s.admin_user_id
       WHERE s.token_hash = ? AND s.admin_user_id = ? AND s.expires_at > NOW()
       LIMIT 1`,
      [tokenHash, payload.sub]
    );
    const row = rows[0];
    if (!row) return null;

    return {
      adminUserId: Number(row.admin_user_id),
      username: row.username,
      expiresAt: new Date(row.expires_at),
    };
  }

  async logout(accessToken: string | undefined): Promise<void> {
    if (!accessToken) return;
    const secret = await this.getSigningSecret();
    const payload = Hs256JwtSigner.verify(accessToken, secret);
    if (!payload) return;
    await this.pool.execute('DELETE FROM admin_sessions WHERE token_hash = ?', [
      hashTokenId(payload.jti),
    ]);
  }

  private async issueSignedSession(
    adminUserId: number,
    username: string,
    createdAt: Date
  ): Promise<AuthSessionIssued> {
    const secret = await this.getSigningSecret();
    const jti = crypto.randomBytes(24).toString('hex');
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + SESSION_TTL_SEC;
    const expiresAt = new Date(expSec * 1000);

    const accessToken = Hs256JwtSigner.sign(
      {
        sub: adminUserId,
        username,
        jti,
        iat: nowSec,
        exp: expSec,
      },
      secret
    );

    await this.pool.execute('DELETE FROM admin_sessions WHERE expires_at <= NOW()');
    await this.pool.execute(
      'INSERT INTO admin_sessions (admin_user_id, token_hash, expires_at) VALUES (?, ?, ?)',
      [adminUserId, hashTokenId(jti), expiresAt]
    );

    return {
      user: { id: adminUserId, username, createdAt },
      accessToken,
      expiresAt,
    };
  }
}
