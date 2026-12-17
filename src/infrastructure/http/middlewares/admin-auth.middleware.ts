import type { NextFunction, Request, Response } from 'express';
import type { IAdminAuthService } from '../../../application/ports/outbound/admin-auth.port.js';
import { ConfigSingleton } from '../../config/env.config.js';

export const ADMIN_COOKIE_NAME = 'ferreteria_admin_session';

export function extractSessionCookie(req: Request): string | undefined {
  const cookieHeader = req.header('cookie');
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === ADMIN_COOKIE_NAME) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export async function isAdminRequest(req: Request, authService?: IAdminAuthService): Promise<boolean> {
  const cfg = ConfigSingleton.getInstance();
  if (!authService) return cfg.NODE_ENV === 'test';

  const token = extractSessionCookie(req);
  const session = await authService.verifySessionToken(token);
  if (session) return true;

  // En pruebas automatizadas sin admin registrado, permite E2E de endpoints
  if (cfg.NODE_ENV === 'test') {
    const hasAdmin = await authService.hasAdmin();
    return !hasAdmin;
  }

  return false;
}

export function createRequireAdminAuth(authService: IAdminAuthService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const allowed = await isAdminRequest(req, authService);
    if (!allowed) {
      const hasAdmin = await authService.hasAdmin();
      res.status(401).json({
        status: 'error',
        error: {
          code: hasAdmin ? 'ADMIN_LOGIN_REQUIRED' : 'ADMIN_SETUP_REQUIRED',
          message: hasAdmin
            ? 'Inicia sesión como administrador para acceder a este recurso.'
            : 'Registra primero la cuenta administradora para habilitar el panel.',
        },
      });
      return;
    }
    next();
  };
}
