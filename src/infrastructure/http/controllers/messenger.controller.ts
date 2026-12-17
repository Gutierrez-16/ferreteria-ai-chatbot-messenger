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

  /**
   * GET /webhook/messenger
   * Handshake oficial de verificación de Webhook de Meta Messenger Platform (tiempo constante).
   */
  verifyWebhook = async (req: Request, res: Response): Promise<void> => {
    if (!(await this.isWebhookActivated())) {
      res.status(503).json({
        status: 'error',
        error: {
          code: 'WEBHOOK_DISABLED',
          message: 'El webhook de Meta Messenger aún no está habilitado. Inicia sesión en /configuracion para activarlo.',
        },
      });
      return;
    }

    const cfg = ConfigSingleton.getInstance();
    const mode = req.query['hub.mode'];
    const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : undefined;
    const challenge = req.query['hub.challenge'];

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
   * POST /webhook/messenger
   * Validación FAIL-CLOSED de X-Hub-Signature-256 sobre req.rawBody, ack inmediato 200 EVENT_RECEIVED
   * y procesamiento asíncrono para evitar timeouts de 20s en Meta.
   */
  receiveWebhook = async (req: Request, res: Response): Promise<void> => {
    if (!(await this.isWebhookActivated())) {
      res.status(503).json({
        status: 'error',
        error: {
          code: 'WEBHOOK_DISABLED',
          message: 'El webhook de Meta Messenger aún no está habilitado. Inicia sesión en /configuracion para activarlo.',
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
