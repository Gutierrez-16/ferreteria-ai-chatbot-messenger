import type { ToolExecutionTrace } from '../../../domain/entities/conversation.entity.js';

export interface LLMToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

export interface LLMChatMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string;
  readonly toolCallId?: string;
  readonly toolName?: string;
}

export type ToolExecutorFn = (
  toolName: string,
  args: Record<string, unknown>
) => Promise<{
  output: unknown;
  summary: string;
}>;

export interface LLMGenerateInput {
  readonly systemPrompt: string;
  readonly history: readonly LLMChatMessage[];
  readonly userMessage: string;
  readonly tools: readonly LLMToolDefinition[];
  readonly executeTool: ToolExecutorFn;
  readonly maxToolIterations: number;
  readonly isFirstInteraction: boolean;
}

export interface LLMGenerateOutput {
  readonly reply: string;
  readonly provider: string;
  readonly model: string;
  readonly tokensUsed: number;
  readonly toolTraces: readonly ToolExecutionTrace[];
}

export interface ILLMProvider {
  readonly providerName: string;
  readonly modelName: string;
  readonly isRealAI: boolean;
  generateReply(input: LLMGenerateInput): Promise<LLMGenerateOutput>;
}
