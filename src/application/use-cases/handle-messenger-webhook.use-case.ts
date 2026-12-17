import type { IProcessIncomingMessageUseCase } from '../ports/inbound/process-message.port.js';
import type { ILogger } from '../ports/outbound/logger.port.js';
import type { IMessagingChannel } from '../ports/outbound/messaging-channel.port.js';

export interface MessengerMessagingEvent {
  readonly sender?: { readonly id?: string };
  readonly recipient?: { readonly id?: string };
  readonly timestamp?: number;
  readonly message?: {
    readonly mid?: string;
    readonly text?: string;
    readonly is_echo?: boolean;
  };
  readonly postback?: {
    readonly mid?: string;
    readonly title?: string;
    readonly payload?: string;
  };
}

export interface MessengerWebhookPayload {
  readonly object?: string;
  readonly entry?: ReadonlyArray<{
    readonly id?: string;
    readonly time?: number;
    readonly messaging?: readonly MessengerMessagingEvent[];
  }>;
}

export interface MessengerEventProcessingResult {
  readonly senderId: string;
  readonly messageId: string | null;
  readonly reply: string;
  readonly deliveredToMeta: boolean;
  readonly deduplicated: boolean;
  readonly conversationId: number;
}

export class HandleMessengerWebhookUseCase {
  constructor(
    private readonly processMessageUseCase: IProcessIncomingMessageUseCase,
    private readonly messengerChannel: IMessagingChannel,
    private readonly logger: ILogger
  ) {}

  async execute(
    payload: MessengerWebhookPayload,
    options: { deliverToMeta?: boolean } = { deliverToMeta: true }
  ): Promise<MessengerEventProcessingResult[]> {
    const results: MessengerEventProcessingResult[] = [];
    const shouldDeliver = options.deliverToMeta ?? true;

    if (payload.object !== 'page' || !Array.isArray(payload.entry)) {
      return results;
    }

    const MAX_ENTRIES = 10;
    const MAX_EVENTS_PER_ENTRY = 20;
    const MAX_TEXT_LENGTH = 4000;

    for (const entry of payload.entry.slice(0, MAX_ENTRIES)) {
      if (!Array.isArray(entry.messaging)) continue;

      for (const event of entry.messaging.slice(0, MAX_EVENTS_PER_ENTRY)) {
        const senderId = event.sender?.id?.trim();
        if (!senderId) continue;

        // Ignorar echoes del propio bot para evitar bucles infinitos
        if (event.message?.is_echo) {
          this.logger.debug({ senderId }, 'Evento is_echo ignorado');
          continue;
        }

        const rawIncoming = event.message?.text?.trim() || event.postback?.title?.trim() || '';
        const incomingText = rawIncoming.slice(0, MAX_TEXT_LENGTH);
        if (!incomingText) {
          this.logger.debug({ senderId }, 'Evento Messenger sin texto procesable omitido');
          continue;
        }

        const externalMessageId = event.message?.mid ?? event.postback?.mid ?? null;

        if (shouldDeliver) {
          await this.safeSendAction(senderId, 'mark_seen');
          await this.safeSendAction(senderId, 'typing_on');
        }

        try {
          const outcome = await this.processMessageUseCase.execute({
            externalUserId: senderId,
            channel: 'messenger',
            message: incomingText,
            externalMessageId,
          });

          let delivered = false;
          if (!outcome.deduplicated && outcome.reply && shouldDeliver) {
            await this.messengerChannel.sendTextMessage(senderId, outcome.reply);
            delivered = true;
          }

          results.push({
            senderId,
            messageId: externalMessageId,
            reply: outcome.reply,
            deliveredToMeta: delivered,
            deduplicated: outcome.deduplicated,
            conversationId: outcome.conversationId,
          });
        } catch (error) {
          this.logger.error(
            { err: error, senderId, externalMessageId },
            'Error procesando evento de Meta Messenger'
          );
        } finally {
          if (shouldDeliver) {
            await this.safeSendAction(senderId, 'typing_off');
          }
        }
      }
    }

    return results;
  }

  private async safeSendAction(
    recipientId: string,
    action: 'mark_seen' | 'typing_on' | 'typing_off'
  ): Promise<void> {
    try {
      await this.messengerChannel.sendSenderAction(recipientId, action);
    } catch (error) {
      this.logger.warn({ err: error, recipientId, action }, 'No se pudo enviar sender_action a Meta');
    }
  }
}
