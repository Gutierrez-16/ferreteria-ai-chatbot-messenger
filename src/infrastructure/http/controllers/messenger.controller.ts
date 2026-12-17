import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { IAdminAuthService } from '../../../application/ports/outbound/admin-auth.port.js';
import type { ILogger } from '../../../application/ports/outbound/logger.port.js';
import type {
  HandleMessengerWebhookUseCase,
  MessengerWebhookPayload,
} from '../../../application/use-cases/handle-messenger-webhook.use-case.js';
import { UnauthorizedError } from '../../../domain/errors/domain-error.js';
import { ConfigSingleton } from '../../config/env.config.js';
import { MetaSignatureVerifier } from '../../messenger/meta-signature.verifier.js';

export const SimulateMessengerSchema = z.object({
  senderPsid: z.string().trim().min(2).max(64).default('psid-demo-ferreteria-01'),
  text: z.string().trim().min(1, { error: 'El texto del mensaje es obligatorio' }).max(2000),
  messageId: z.string().trim().max(120).optional(),
});

const SIMULATOR_ONLY_SECRET = 'local-sandbox-simulator-hmac-key-not-production';

export class MessengerController {
  constructor(
    private readonly handleWebhookUseCase: HandleMessengerWebhookUseCase,
    private readonly logger: ILogger,
    private readonly authService?: IAdminAuthService
  ) {}

  private async isWebhookActivated(): Promise<boolean> {
    const cfg = ConfigSingleton.getInstance();
    if (cfg.NODE_ENV === 'test') return true;
    const hasAdmin = this.authService ? await this.authService.hasAdmin() : true;
    return hasAdmin && cfg.META_WEBHOOK_ENABLED;
  }

  private isMatchingWebhookId(req: Request): boolean {
    const cfg = ConfigSingleton.getInstance();
    const expected = cfg.META_WEBHOOK_ID;
    const rawParam = req.params.webhookId;
    const provided = Array.isArray(rawParam) ? rawParam[0] : rawParam;

    // Si no se ha generado ID dinámico todavía (p. ej. pruebas locales sin slug), permite la ruta base en modo test
    if (!expected) {
      return cfg.NODE_ENV === 'test' && !provided;
    }
    if (!provided) return false;
    return MetaSignatureVerifier.verifyToken(provided, expected);
  }

  /**
   * GET /webhook/messenger/:webhookId (y fallback amistoso en /webhook/messenger)
   * - Si llega un navegador sin parámetros hub.*, jamás muestra "Forbidden": responde estado amigable o redirige a /configuracion.
   * - Si llega Meta con hub.mode=subscribe, valida webhook activo + ID dinámico + Verify Token en tiempo constante.
   */
  verifyWebhook = async (req: Request, res: Response): Promise<void> => {
    const cfg = ConfigSingleton.getInstance();
    const mode = req.query['hub.mode'];
    const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : undefined;
    const challenge = req.query['hub.challenge'];
    const isMetaChallenge = mode !== undefined || token !== undefined || challenge !== undefined;
    const activated = await this.isWebhookActivated();
    const idMatches = this.isMatchingWebhookId(req);

    // Visita directa desde navegador o health check humano (sin parámetros de Meta)
    if (!isMetaChallenge) {
      if (activated && idMatches) {
        res.status(200).json({
          status: 'ok',
          webhook: 'active',
          message: 'Webhook dinámico de Meta Messenger activo y listo para verificación de Meta.',
        });
        return;
      }

      if (req.accepts(['html', 'json']) === 'html') {
        res.redirect(302, '/configuracion');
        return;
      }

      res.status(200).json({
        status: 'inactive',
        webhook: 'inactive',
        message: 'Habilita el webhook de Meta Messenger en /configuracion para generar tu URL dinámica.',
      });
      return;
    }

    if (!activated || !idMatches) {
      this.logger.warn({ activated, idMatches }, 'Handshake Meta recibido en webhook inactivo o URL inválida');
      res.sendStatus(403);
      return;
    }

    if (
      mode === 'subscribe' &&
      MetaSignatureVerifier.verifyToken(token, cfg.META_VERIFY_TOKEN) &&
      typeof challenge === 'string'
    ) {
      this.logger.info('Meta Messenger Webhook verificado correctamente');
      res.status(200).type('text/plain').send(challenge);
      return;
    }

    this.logger.warn({ mode, hasToken: Boolean(token) }, 'Fallo de verificación de Webhook Meta');
    res.sendStatus(403);
  };

  /**
   * POST /webhook/messenger/:webhookId
   * Validación FAIL-CLOSED de ID dinámico y X-Hub-Signature-256 sobre req.rawBody, ack inmediato 200 EVENT_RECEIVED.
   */
  receiveWebhook = async (req: Request, res: Response): Promise<void> => {
    if (!(await this.isWebhookActivated()) || !this.isMatchingWebhookId(req)) {
      res.status(404).json({
        status: 'error',
        error: {
          code: 'WEBHOOK_NOT_ACTIVE',
          message: 'Webhook no activo o URL de webhook inválida.',
        },
      });
      return;
    }

    const cfg = ConfigSingleton.getInstance();

    const mustEnforceSignature = cfg.NODE_ENV === 'production' || cfg.META_ENFORCE_SIGNATURE;
    if (mustEnforceSignature) {
      if (!cfg.META_APP_SECRET) {
        throw new UnauthorizedError('META_APP_SECRET no configurado para validar firmas de Meta.');
      }
      const signature = req.header('x-hub-signature-256');
      const isValid = MetaSignatureVerifier.verify(req.rawBody, signature, cfg.META_APP_SECRET);
      if (!isValid) {
        throw new UnauthorizedError('Firma X-Hub-Signature-256 inválida o ausente.');
      }
    }

    const payload = (req.body ?? {}) as MessengerWebhookPayload;
    if (payload.object !== 'page') {
      res.sendStatus(404);
      return;
    }

    res.status(200).type('text/plain').send('EVENT_RECEIVED');

    void this.handleWebhookUseCase.execute(payload, { deliverToMeta: true }).catch((error) => {
      this.logger.error({ err: error }, 'Error asíncrono procesando webhook de Meta Messenger');
    });
  };

  /**
   * POST /api/messenger/simulate
   * Disponible solo en desarrollo/pruebas (bloqueado con 403 en producción).
   * Usa una clave aislada de sandbox (nunca firma con META_APP_SECRET real).
   */
  simulateWebhook = async (req: Request, res: Response): Promise<void> => {
    const cfg = ConfigSingleton.getInstance();
    if (cfg.NODE_ENV === 'production') {
      res.status(403).json({
        status: 'error',
        error: {
          code: 'FORBIDDEN',
          message: 'El simulador de webhook está deshabilitado en producción.',
        },
      });
      return;
    }

    const body = req.body as z.infer<typeof SimulateMessengerSchema>;
    const mid = body.messageId || `m_sim_${crypto.randomBytes(6).toString('hex')}`;
    const timestamp = Date.now();

    const payload: MessengerWebhookPayload = {
      object: 'page',
      entry: [
        {
          id: 'PAGE_FERRETERIA_DEMO',
          time: timestamp,
          messaging: [
            {
              sender: { id: body.senderPsid },
              recipient: { id: 'PAGE_FERRETERIA_DEMO' },
              timestamp,
              message: {
                mid,
                text: body.text,
              },
            },
          ],
        },
      ],
    };

    const rawJson = JSON.stringify(payload);
    const signatureHeader = MetaSignatureVerifier.sign(rawJson, SIMULATOR_ONLY_SECRET);
    const signatureValid = MetaSignatureVerifier.verify(
      Buffer.from(rawJson, 'utf8'),
      signatureHeader,
      SIMULATOR_ONLY_SECRET
    );

    const outcomes = await this.handleWebhookUseCase.execute(payload, { deliverToMeta: false });

    res.status(200).json({
      status: 'ok',
      data: {
        simulatedHeaders: {
          'Content-Type': 'application/json',
          'X-Hub-Signature-256': signatureHeader,
        },
        signatureVerified: signatureValid,
        webhookPayload: payload,
        outcomes,
      },
    });
  };
}
