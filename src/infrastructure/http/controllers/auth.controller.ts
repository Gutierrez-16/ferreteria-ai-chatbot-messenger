import type { Request, Response } from 'express';
import { z } from 'zod';
import type { IAdminAuthService } from '../../../application/ports/outbound/admin-auth.port.js';
import { ADMIN_COOKIE_NAME, extractSessionCookie } from '../middlewares/admin-auth.middleware.js';

export const AuthCredentialsSchema = z.object({
  username: z.string().trim().min(3, { error: 'Usuario mínimo 3 caracteres' }).max(40),
  password: z.string().min(6, { error: 'Contraseña mínimo 6 caracteres' }).max(128),
});

function setSessionCookie(req: Request, res: Response, rawToken: string, expiresAt: Date): void {
  const isHttps = req.secure || req.protocol === 'https';
  res.cookie(ADMIN_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    expires: expiresAt,
    path: '/',
  });
}

export class AuthController {
  constructor(private readonly authService: IAdminAuthService) {}

  getStatus = async (req: Request, res: Response): Promise<void> => {
    const [hasAdmin, session] = await Promise.all([
      this.authService.hasAdmin(),
      this.authService.verifySessionToken(extractSessionCookie(req)),
    ]);

    res.status(200).json({
      status: 'ok',
      data: {
        hasAdmin,
        authenticated: Boolean(session),
        username: session?.username ?? null,
      },
    });
  };

  register = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof AuthCredentialsSchema>;
    const issued = await this.authService.registerFirstAdmin(body.username, body.password);
    setSessionCookie(req, res, issued.rawToken, issued.expiresAt);

    res.status(201).json({
      status: 'ok',
      data: {
        hasAdmin: true,
        authenticated: true,
        username: issued.user.username,
      },
    });
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof AuthCredentialsSchema>;
    const issued = await this.authService.login(body.username, body.password);
    setSessionCookie(req, res, issued.rawToken, issued.expiresAt);

    res.status(200).json({
      status: 'ok',
      data: {
        hasAdmin: true,
        authenticated: true,
        username: issued.user.username,
      },
    });
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const token = extractSessionCookie(req);
    await this.authService.logout(token);
    res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
    res.status(200).json({ status: 'ok', data: { authenticated: false } });
  };
}
