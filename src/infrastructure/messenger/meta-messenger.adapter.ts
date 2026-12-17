import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import type { IMessagingChannel } from '../../application/ports/outbound/messaging-channel.port.js';
import { ExternalServiceError } from '../../domain/errors/domain-error.js';

const MESSENGER_MAX_CHARS = 1950;
const GRAPH_API_TIMEOUT_MS = 15_000;

export interface MetaMessengerConfig {
  readonly graphApiVersion: string;
  readonly pageAccessToken: string;
}

/**
 * Strategy Adapter: Integración oficial con Meta Messenger Send API (Graph API v22.0+).
 * - Soporta lectura dinámica de configuración para cambios en caliente desde el panel.
 * - Autentica mediante header Authorization: Bearer y timeout explícito.
 * - Segmenta automáticamente respuestas largas respetando el límite de 2,000 caracteres.
 */
export class MetaMessengerAdapter implements IMessagingChannel {
  readonly channelName = 'meta-messenger';

  constructor(
    private readonly getConfig: () => MetaMessengerConfig,
    private readonly logger: ILogger
  ) {}

  async sendTextMessage(recipientId: string, text: string): Promise<void> {
    // Messenger renderiza negrita con *asterisco simple* (no **doble**)
    const messengerFormatted = text.replace(/\*\*([^*\n]+)\*\*/g, '*$1*');
    const chunks = MetaMessengerAdapter.chunkMessage(messengerFormatted, MESSENGER_MAX_CHARS);
    const cfg = this.getConfig();

    if (!cfg.pageAccessToken) {
      this.logger.warn(
        { recipientId, chunkCount: chunks.length },
        'META_PAGE_ACCESS_TOKEN no configurado: envío a Meta Send API ejecutado en modo dry-run'
      );
      return;
    }

    for (const chunk of chunks) {
      await this.postToGraphApi(cfg, {
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: { text: chunk },
      });
    }
  }

  async sendSenderAction(
    recipientId: string,
    action: 'mark_seen' | 'typing_on' | 'typing_off'
  ): Promise<void> {
    const cfg = this.getConfig();
    if (!cfg.pageAccessToken) return;

    await this.postToGraphApi(cfg, {
      recipient: { id: recipientId },
      sender_action: action,
    });
  }

  private async postToGraphApi(
    cfg: MetaMessengerConfig,
    payload: Record<string, unknown>
  ): Promise<void> {
    const endpointUrl = `https://graph.facebook.com/${cfg.graphApiVersion}/me/messages`;
    const response = await fetch(endpointUrl, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${cfg.pageAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(GRAPH_API_TIMEOUT_MS),
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      this.logger.error(
        { status: response.status, errorBody: errorBody.slice(0, 400) },
        'Meta Send API respondió con error'
      );
      throw new ExternalServiceError(`Meta Messenger Send API error (${response.status})`);
    }
  }

  static chunkMessage(text: string, maxChars = MESSENGER_MAX_CHARS): string[] {
    const cleaned = text.trim();
    if (!cleaned) return [];
    if ([...cleaned].length <= maxChars) return [cleaned];

    const chunks: string[] = [];
    let remaining = cleaned;

    while ([...remaining].length > maxChars) {
      const slice = [...remaining].slice(0, maxChars).join('');
      let splitAt = slice.lastIndexOf('\n\n');
      if (splitAt < maxChars * 0.4) splitAt = slice.lastIndexOf('\n');
      if (splitAt < maxChars * 0.4) splitAt = slice.lastIndexOf(' ');
      if (splitAt < maxChars * 0.3) splitAt = slice.length;

      chunks.push(remaining.slice(0, splitAt).trim());
      remaining = remaining.slice(splitAt).trim();
    }

    if (remaining) {
      chunks.push(remaining);
    }

    return chunks;
  }
}
