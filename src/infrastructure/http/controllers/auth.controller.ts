import type { Request, Response } from 'express';
import { z } from 'zod';
import type { IAdminAuthService } from '../../../application/ports/outbound/admin-auth.port.js';
import { extractBearerOrCookieToken } from '../middlewares/admin-auth.middleware.js';

export const AuthCredentialsSchema = z.object({
  username: z.string().trim().min(3, { error: 'Usuario mínimo 3 caracteres' }).max(40),
  password: z.string().min(6, { error: 'Contraseña mínimo 6 caracteres' }).max(128),
});

export class AuthController {
  constructor(private readonly authService: IAdminAuthService) {}

  getStatus = async (req: Request, res: Response): Promise<void> => {
    const [hasAdmin, session] = await Promise.all([
      this.authService.hasAdmin(),
      this.authService.verifyAccessToken(extractBearerOrCookieToken(req)),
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
    // Revoca sesión temporal para exigir paso explícito por Login tras el registro inicial
    await this.authService.logout(issued.accessToken);

    res.status(201).json({
      status: 'ok',
      data: {
        hasAdmin: true,
        registered: true,
        authenticated: false,
        username: issued.user.username,
      },
    });
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof AuthCredentialsSchema>;
    const issued = await this.authService.login(body.username, body.password);

    res.status(200).json({
      status: 'ok',
      data: {
        hasAdmin: true,
        authenticated: true,
        username: issued.user.username,
        accessToken: issued.accessToken,
        tokenType: 'Bearer',
        expiresAt: issued.expiresAt.toISOString(),
      },
    });
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    await this.authService.logout(extractBearerOrCookieToken(req));
    res.status(200).json({ status: 'ok', data: { authenticated: false } });
  };
}
