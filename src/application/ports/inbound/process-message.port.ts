import type { ToolExecutionTrace } from '../../../domain/entities/conversation.entity.js';
import type { ChannelType } from '../../../domain/value-objects/channel.vo.js';

export interface ProcessIncomingMessageRequest {
  readonly externalUserId: string;
  readonly channel: ChannelType;
  readonly message: string;
  readonly externalMessageId?: string | null;
}

export interface ProcessIncomingMessageResponse {
  readonly conversationId: number;
  readonly userId: number;
  readonly reply: string;
  readonly isFirstInteraction: boolean;
  readonly provider: string;
  readonly model: string;
  readonly tokensUsed: number;
  readonly latencyMs: number;
  readonly toolTraces: readonly ToolExecutionTrace[];
  readonly deduplicated: boolean;
}

export interface IProcessIncomingMessageUseCase {
  execute(request: ProcessIncomingMessageRequest): Promise<ProcessIncomingMessageResponse>;
}
