import type { LLMToolDefinition } from '../ports/outbound/llm-provider.port.js';

export interface ToolExecutionContext {
  readonly userId: number;
  readonly conversationId: number;
}

export interface ToolExecutionResult {
  readonly output: unknown;
  readonly summary: string;
}

/**
 * Strategy / Command Interface for autonomous AI chatbot tools.
 * Cumple OCP (Open/Closed) y SRP (Single Responsibility).
 */
export interface IChatbotTool {
  readonly definition: LLMToolDefinition;
  execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolExecutionResult>;
}
