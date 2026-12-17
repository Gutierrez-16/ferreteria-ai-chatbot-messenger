import type { LLMToolDefinition } from '../ports/outbound/llm-provider.port.js';
import type { IChatbotTool, ToolExecutionContext, ToolExecutionResult } from './tool.interface.js';

/**
 * Registry / Factory Pattern para gestionar herramientas autónomas del agente AI.
 */
export class ToolRegistry {
  private readonly tools = new Map<string, IChatbotTool>();

  constructor(initialTools: readonly IChatbotTool[] = []) {
    for (const tool of initialTools) {
      this.register(tool);
    }
  }

  register(tool: IChatbotTool): void {
    this.tools.set(tool.definition.name, tool);
  }

  getDefinitions(): LLMToolDefinition[] {
    return Array.from(this.tools.values()).map((tool) => tool.definition);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  async execute(
    toolName: string,
    args: Record<string, unknown>,
    context: ToolExecutionContext
  ): Promise<ToolExecutionResult> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      return {
        output: { error: `Herramienta desconocida: ${toolName}` },
        summary: `Tool no encontrada (${toolName})`,
      };
    }

    return tool.execute(args, context);
  }
}
