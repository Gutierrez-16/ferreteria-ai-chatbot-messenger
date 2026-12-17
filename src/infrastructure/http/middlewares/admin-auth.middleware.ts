import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ConfigSingleton } from '../../config/env.config.js';

export interface AdminAccessResult {
  readonly allowed: boolean;
  readonly protected: boolean;
  readonly reason: 'authenticated' | 'local_dev' | 'test_mode' | 'required' | 'unconfigured_remote';
  readonly status: number;
  readonly message: string;
}

function timingSafeSecretEquals(received: string, expected: string): boolean {
  if (!received || !expected) return false;
  const hashA = crypto.createHash('sha256').update(received, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function extractAdminKey(req: Request): string {
  const headerKey = req.header('x-admin-key')?.trim();
  if (headerKey) return headerKey;
  const auth = req.header('authorization')?.trim() ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function isStrictLocalLoopback(req: Request): boolean {
  // Si viene a través de un túnel o proxy inverso (ngrok, Cloudflare, Nginx/Apache), NO es acceso local directo
  const proxyHeaders = [
    req.header('x-forwarded-for'),
    req.header('x-real-ip'),
    req.header('forwarded'),
    req.header('cf-connecting-ip'),
  ];
  if (proxyHeaders.some((h) => Boolean(h && h.trim().length > 0))) {
    return false;
  }

  const remote = req.socket?.remoteAddress ?? '';
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
}

export function evaluateAdminAccess(req: Request): AdminAccessResult {
  const cfg = ConfigSingleton.getInstance();

  if (cfg.NODE_ENV === 'test' && !cfg.ADMIN_ACCESS_KEY) {
    return {
      allowed: true,
      protected: false,
      reason: 'test_mode',
      status: 200,
      message: 'Modo pruebas.',
    };
  }

  if (cfg.ADMIN_ACCESS_KEY) {
    const provided = extractAdminKey(req);
    if (timingSafeSecretEquals(provided, cfg.ADMIN_ACCESS_KEY)) {
      return {
        allowed: true,
        protected: true,
        reason: 'authenticated',
        status: 200,
        message: 'Acceso administrativo autorizado.',
      };
    }
    return {
      allowed: false,
      protected: true,
      reason: 'required',
      status: 401,
      message: 'Acceso administrativo restringido. Ingresa la clave ADMIN_ACCESS_KEY configurada en .env.',
    };
  }

  // Sin ADMIN_ACCESS_KEY: permitido SOLO en desarrollo desde localhost directo (bloqueado en producción, ngrok o IPs externas)
  if (cfg.NODE_ENV !== 'production' && isStrictLocalLoopback(req)) {
    return {
      allowed: true,
      protected: false,
      reason: 'local_dev',
      status: 200,
      message: 'Acceso local en desarrollo.',
    };
  }

  return {
    allowed: false,
    protected: true,
    reason: 'unconfigured_remote',
    status: 403,
    message:
      'Panel administrativo bloqueado para conexiones externas porque ADMIN_ACCESS_KEY no está configurado en .env.',
  };
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const result = evaluateAdminAccess(req);
  if (!result.allowed) {
    res.status(result.status).json({
      status: 'error',
      error: {
        code: result.reason === 'required' ? 'ADMIN_AUTH_REQUIRED' : 'ADMIN_AUTH_NOT_CONFIGURED',
        message: result.message,
      },
    });
    return;
  }
  next();
}

export function getAdminAuthStatus(req: Request, res: Response): void {
  const result = evaluateAdminAccess(req);
  res.status(200).json({
    status: 'ok',
    data: {
      protected: result.protected,
      unlocked: result.allowed,
      reason: result.reason,
    },
  });
}
