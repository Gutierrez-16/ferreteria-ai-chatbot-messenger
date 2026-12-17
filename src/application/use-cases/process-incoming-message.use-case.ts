import { BUSINESS_RULES } from '../../domain/constants/business-rules.js';
import type { ToolExecutionTrace } from '../../domain/entities/conversation.entity.js';
import { ValidationError } from '../../domain/errors/domain-error.js';
import { normalizeSpanishText } from '../../domain/utils/text-normalizer.js';
import type {
  IProcessIncomingMessageUseCase,
  ProcessIncomingMessageRequest,
  ProcessIncomingMessageResponse,
} from '../ports/inbound/process-message.port.js';
import type { ICacheService } from '../ports/outbound/cache.port.js';
import type { IConversationRepository } from '../ports/outbound/conversation-repository.port.js';
import type { ILLMProvider, LLMChatMessage } from '../ports/outbound/llm-provider.port.js';
import type { ILogger } from '../ports/outbound/logger.port.js';
import type { IUserRepository } from '../ports/outbound/user-repository.port.js';
import { SystemPromptBuilder } from '../prompts/system-prompt.builder.js';
import type { ToolRegistry } from '../tools/tool-registry.js';

const PURE_GREETING_PATTERN =
  /^(hol|hola+|buenas|buenos dias|buenas tardes|buenas noches|hey|hello|hi|saludos|que tal|buen dia|estimados|aloha)(\s+(ferreteria|bot|asistente|equipo|amigo|amigos|por favor|disculpa))?$/i;

export interface ProcessMessageConfig {
  readonly appName: string;
  readonly historyLimit: number;
  readonly maxToolIterations: number;
}

export class ProcessIncomingMessageUseCase implements IProcessIncomingMessageUseCase {
  constructor(
    private readonly userRepo: IUserRepository,
    private readonly conversationRepo: IConversationRepository,
    private readonly llmProvider: ILLMProvider,
    private readonly toolRegistry: ToolRegistry,
    private readonly logger: ILogger,
    private readonly config: ProcessMessageConfig,
    private readonly cache?: ICacheService
  ) {}

  async execute(request: ProcessIncomingMessageRequest): Promise<ProcessIncomingMessageResponse> {
    const startedAt = Date.now();
    const cleanedMessage = request.message.trim();

    if (!cleanedMessage) {
      throw new ValidationError('El mensaje no puede estar vacío.');
    }

    const user = await this.userRepo.upsert({
      externalId: request.externalUserId.trim(),
      channel: request.channel,
    });

    const conversation = await this.conversationRepo.findOrCreateActive(user.id, request.channel);

    // Idempotencia con caché TTL O(1) + verificación MySQL (evita duplicados en reintentos de Meta)
    if (request.externalMessageId) {
      const cacheKey = `mid:${request.externalMessageId}`;
      const cachedHit = this.cache?.has(cacheKey) ?? false;
      const alreadyProcessed =
        cachedHit || (await this.conversationRepo.hasExternalMessageId(request.externalMessageId));
      if (alreadyProcessed) {
        this.cache?.set(cacheKey, true, 10 * 60 * 1000);
        this.logger.info(
          { externalMessageId: request.externalMessageId, conversationId: conversation.id, cachedHit },
          'Mensaje duplicado omitido por idempotencia'
        );
        return {
          conversationId: conversation.id,
          userId: user.id,
          reply: '',
          isFirstInteraction: conversation.isFirstInteraction,
          provider: this.llmProvider.providerName,
          model: this.llmProvider.modelName,
          tokensUsed: 0,
          latencyMs: Date.now() - startedAt,
          toolTraces: [],
          deduplicated: true,
        };
      }
      this.cache?.set(cacheKey, true, 10 * 60 * 1000);
    }

    const recentMessages = await this.conversationRepo.getRecentMessages(
      conversation.id,
      this.config.historyLimit
    );

    const isFirstInteraction = conversation.isFirstInteraction || recentMessages.length === 0;

    // Persistir mensaje entrante del usuario (protegido contra race condition por UNIQUE external_message_id)
    try {
      await this.conversationRepo.saveMessage({
        conversationId: conversation.id,
        externalMessageId: request.externalMessageId ?? null,
        role: 'user',
        content: cleanedMessage,
      });
    } catch (error) {
      const errCode = (error as { code?: string; errno?: number } | null)?.code;
      const errNo = (error as { errno?: number } | null)?.errno;
      if (request.externalMessageId && (errCode === 'ER_DUP_ENTRY' || errNo === 1062)) {
        return {
          conversationId: conversation.id,
          userId: user.id,
          reply: '',
          isFirstInteraction: conversation.isFirstInteraction,
          provider: this.llmProvider.providerName,
          model: this.llmProvider.modelName,
          tokensUsed: 0,
          latencyMs: Date.now() - startedAt,
          toolTraces: [],
          deduplicated: true,
        };
      }
      throw error;
    }

    // Regla de negocio: si es la primera vez y el usuario solo saluda, responder saludo oficial exacto
    if (isFirstInteraction && this.isPureGreeting(cleanedMessage)) {
      const reply = BUSINESS_RULES.FIRST_GREETING;
      const latencyMs = Date.now() - startedAt;

      await this.conversationRepo.saveMessage({
        conversationId: conversation.id,
        role: 'assistant',
        content: reply,
        tokensUsed: 0,
        latencyMs,
      });
      await this.conversationRepo.markFirstInteractionComplete(conversation.id);

      return {
        conversationId: conversation.id,
        userId: user.id,
        reply,
        isFirstInteraction: true,
        provider: this.llmProvider.providerName,
        model: this.llmProvider.modelName,
        tokensUsed: 0,
        latencyMs,
        toolTraces: [],
        deduplicated: false,
      };
    }

    const historyForLLM: LLMChatMessage[] = recentMessages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));

    const systemPrompt = SystemPromptBuilder.build({
      appName: this.config.appName,
      isFirstInteraction,
      userProfile: user,
    });

    const toolTraces: ToolExecutionTrace[] = [];

    const llmResult = await this.llmProvider.generateReply({
      systemPrompt,
      history: historyForLLM,
      userMessage: cleanedMessage,
      tools: this.toolRegistry.getDefinitions(),
      maxToolIterations: this.config.maxToolIterations,
      isFirstInteraction,
      executeTool: async (toolName, args) => {
        const t0 = Date.now();
        const result = await this.toolRegistry.execute(toolName, args, {
          userId: user.id,
          conversationId: conversation.id,
        });
        toolTraces.push({
          toolName,
          args,
          resultSummary: result.summary,
          durationMs: Date.now() - t0,
        });
        return result;
      },
    });

    const finalReply = this.ensureFirstGreeting(llmResult.reply, isFirstInteraction);
    const mergedTraces = toolTraces.length > 0 ? toolTraces : llmResult.toolTraces;
    const latencyMs = Date.now() - startedAt;

    await this.conversationRepo.saveMessage({
      conversationId: conversation.id,
      role: 'assistant',
      content: finalReply,
      toolName: mergedTraces.length > 0 ? mergedTraces.map((t) => t.toolName).join(',') : null,
      toolPayload: mergedTraces.length > 0 ? { toolTraces: mergedTraces } : null,
      tokensUsed: llmResult.tokensUsed,
      latencyMs,
    });

    if (isFirstInteraction) {
      await this.conversationRepo.markFirstInteractionComplete(conversation.id);
    }

    return {
      conversationId: conversation.id,
      userId: user.id,
      reply: finalReply,
      isFirstInteraction,
      provider: llmResult.provider,
      model: llmResult.model,
      tokensUsed: llmResult.tokensUsed,
      latencyMs,
      toolTraces: mergedTraces,
      deduplicated: false,
    };
  }

  private isPureGreeting(message: string): boolean {
    const normalized = normalizeSpanishText(message);
    return PURE_GREETING_PATTERN.test(normalized);
  }

  private ensureFirstGreeting(reply: string, isFirstInteraction: boolean): string {
    const trimmed = reply.trim();
    if (!isFirstInteraction) return trimmed;
    const normReply = normalizeSpanishText(trimmed);
    const normGreeting = normalizeSpanishText(BUSINESS_RULES.FIRST_GREETING);
    if (normReply.startsWith(normGreeting)) {
      return trimmed;
    }
    return `${BUSINESS_RULES.FIRST_GREETING}\n\n${trimmed}`;
  }
}
