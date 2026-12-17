import type { Request, Response } from 'express';
import { z } from 'zod';
import type { IProcessIncomingMessageUseCase } from '../../../application/ports/inbound/process-message.port.js';
import type { IConversationRepository } from '../../../application/ports/outbound/conversation-repository.port.js';
import type { IUserRepository } from '../../../application/ports/outbound/user-repository.port.js';
import { NotFoundError, ValidationError } from '../../../domain/errors/domain-error.js';

export const SendMessageSchema = z.object({
  userId: z.string().trim().min(1, { error: 'userId es obligatorio' }).max(120),
  message: z.string().trim().min(1, { error: 'El mensaje no puede estar vacío' }).max(4000),
  channel: z.enum(['web', 'messenger', 'api']).default('web'),
  externalMessageId: z.string().trim().max(180).optional(),
});

export const ResetConversationSchema = z.object({
  userId: z.string().trim().min(1, { error: 'userId es obligatorio' }).max(120),
  channel: z.enum(['web', 'messenger', 'api']).default('web'),
});

export class ChatController {
  constructor(
    private readonly processMessageUseCase: IProcessIncomingMessageUseCase,
    private readonly conversationRepo: IConversationRepository,
    private readonly userRepo: IUserRepository
  ) {}

  sendMessage = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof SendMessageSchema>;

    const result = await this.processMessageUseCase.execute({
      externalUserId: body.userId,
      channel: body.channel,
      message: body.message,
      externalMessageId: body.externalMessageId ?? null,
    });

    res.status(200).json({
      status: 'ok',
      data: result,
    });
  };

  listConversations = async (req: Request, res: Response): Promise<void> => {
    const rawLimit = Number(req.query.limit ?? 20);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 20;
    const conversations = await this.conversationRepo.listRecentConversations(limit);

    res.status(200).json({
      status: 'ok',
      data: conversations,
    });
  };

  getConversationMessages = async (req: Request, res: Response): Promise<void> => {
    const conversationId = Number(req.params.id);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      throw new ValidationError('ID de conversación inválido.');
    }

    const conversation = await this.conversationRepo.findById(conversationId);
    if (!conversation) {
      throw new NotFoundError(`Conversación ${conversationId} no encontrada.`);
    }

    const messages = await this.conversationRepo.getRecentMessages(conversationId, 100);
    res.status(200).json({
      status: 'ok',
      data: {
        conversation,
        messages,
      },
    });
  };

  resetConversation = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof ResetConversationSchema>;
    const user = await this.userRepo.upsert({
      externalId: body.userId,
      channel: body.channel,
    });
    const freshConversation = await this.conversationRepo.resetConversation(user.id, body.channel);

    res.status(200).json({
      status: 'ok',
      data: {
        conversationId: freshConversation.id,
        userId: user.id,
        isFirstInteraction: freshConversation.isFirstInteraction,
      },
    });
  };
}
