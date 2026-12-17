import type { NextFunction, Request, Response } from 'express';
import type { IAdminAuthService } from '../../../application/ports/outbound/admin-auth.port.js';
import { ConfigSingleton } from '../../config/env.config.js';

export function extractBearerOrCookieToken(req: Request): string | undefined {
  const authHeader = req.header('authorization')?.trim() ?? '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return undefined;
}

export async function isAdminRequest(req: Request, authService?: IAdminAuthService): Promise<boolean> {
  const cfg = ConfigSingleton.getInstance();
  if (!authService) return cfg.NODE_ENV === 'test';

  const token = extractBearerOrCookieToken(req);
  const session = await authService.verifyAccessToken(token);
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
            ? 'Inicia sesión para obtener un Access Token válido.'
            : 'Registra primero la cuenta administradora para habilitar el sistema.',
        },
      });
      return;
    }
    next();
  };
}
