import type { ChannelType } from '../value-objects/channel.vo.js';

export type MessageRole = 'user' | 'assistant' | 'system' | 'tool';

export interface ToolExecutionTrace {
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  readonly resultSummary: string;
  readonly durationMs: number;
}

export interface Conversation {
  readonly id: number;
  readonly userId: number;
  readonly channel: ChannelType;
  readonly status: 'active' | 'closed';
  readonly isFirstInteraction: boolean;
  readonly contextSummary: string | null;
  readonly lastMessageAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ChatMessage {
  readonly id: number;
  readonly conversationId: number;
  readonly externalMessageId: string | null;
  readonly role: MessageRole;
  readonly content: string;
  readonly toolName: string | null;
  readonly toolPayload: Record<string, unknown> | null;
  readonly tokensUsed: number;
  readonly latencyMs: number;
  readonly createdAt: Date;
}

export interface CreateMessageInput {
  readonly conversationId: number;
  readonly externalMessageId?: string | null;
  readonly role: MessageRole;
  readonly content: string;
  readonly toolName?: string | null;
  readonly toolPayload?: Record<string, unknown> | null;
  readonly tokensUsed?: number;
  readonly latencyMs?: number;
}
