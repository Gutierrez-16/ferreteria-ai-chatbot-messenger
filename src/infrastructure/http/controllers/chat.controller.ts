import type { Request, Response } from 'express';
import { z } from 'zod';
import type { IProcessIncomingMessageUseCase } from '../../../application/ports/inbound/process-message.port.js';
import type { IAdminAuthService } from '../../../application/ports/outbound/admin-auth.port.js';
import type { IConversationRepository } from '../../../application/ports/outbound/conversation-repository.port.js';
import type { IUserRepository } from '../../../application/ports/outbound/user-repository.port.js';
import { NotFoundError, ValidationError } from '../../../domain/errors/domain-error.js';
import { isAdminRequest } from '../middlewares/admin-auth.middleware.js';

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
    private readonly userRepo: IUserRepository,
    private readonly authService?: IAdminAuthService
  ) {}

  sendMessage = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof SendMessageSchema>;
    const isAdmin = await isAdminRequest(req, this.authService);
    // Evita suplantación de PSIDs de Meta Messenger desde clientes públicos no administrativos
    const safeChannel = isAdmin ? body.channel : 'web';
    const safeExternalMsgId = isAdmin ? (body.externalMessageId ?? null) : null;

    const result = await this.processMessageUseCase.execute({
      externalUserId: body.userId,
      channel: safeChannel,
      message: body.message,
      externalMessageId: safeExternalMsgId,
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
    const isAdmin = await isAdminRequest(req, this.authService);
    const safeChannel = isAdmin ? body.channel : 'web';

    const user = await this.userRepo.upsert({
      externalId: body.userId,
      channel: safeChannel,
    });
    const freshConversation = await this.conversationRepo.resetConversation(user.id, safeChannel);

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
