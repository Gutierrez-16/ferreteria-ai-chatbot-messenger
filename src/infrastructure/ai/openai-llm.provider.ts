import OpenAI from 'openai';
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';
import type {
  ILLMProvider,
  LLMGenerateInput,
  LLMGenerateOutput,
} from '../../application/ports/outbound/llm-provider.port.js';
import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import { BUSINESS_RULES } from '../../domain/constants/business-rules.js';
import { ExternalServiceError } from '../../domain/errors/domain-error.js';

/**
 * Strategy Adapter: Proveedor principal con SDK oficial de OpenAI v7+ y Function Calling autónomo.
 * También soporta cualquier API compatible con OpenAI (Groq, OpenRouter, DeepSeek, Ollama) vía baseURL.
 */
export class OpenAILLMProvider implements ILLMProvider {
  readonly providerName: string;
  readonly modelName: string;
  readonly isRealAI = true;
  private readonly client: OpenAI;
  private readonly temperature: number;

  constructor(
    apiKey: string,
    modelName: string,
    temperature: number,
    private readonly logger: ILogger,
    options: { baseURL?: string; providerName?: string } = {}
  ) {
    this.client = new OpenAI({
      apiKey,
      ...(options.baseURL ? { baseURL: options.baseURL } : {}),
    });
    this.modelName = modelName;
    this.temperature = temperature;
    this.providerName = options.providerName ?? 'openai';
  }

  async generateReply(input: LLMGenerateInput): Promise<LLMGenerateOutput> {
    const tools: ChatCompletionTool[] = input.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));

    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: input.systemPrompt },
      ...input.history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          content: m.content,
        })),
      { role: 'user', content: input.userMessage },
    ];

    let totalTokens = 0;

    const isReasoningModel = /^(o\d|gpt-5)/i.test(this.modelName);

    try {
      for (let iteration = 0; iteration < input.maxToolIterations; iteration++) {
        let response;
        try {
          response = await this.client.chat.completions.create({
            model: this.modelName,
            ...(isReasoningModel ? {} : { temperature: this.temperature }),
            messages,
            tools: tools.length > 0 ? tools : undefined,
            tool_choice: tools.length > 0 ? 'auto' : undefined,
          });
        } catch (apiError) {
          this.logger.error({ err: apiError }, 'Error invocando OpenAI Chat Completions');
          const status = (apiError as { status?: number })?.status;
          const code = (apiError as { code?: string })?.code;
          const detail =
            status === 401
              ? 'API Key de OpenAI inválida o revocada (HTTP 401). Verifica Configuración.'
              : status === 429
                ? 'Límite de cuota o rate limit alcanzado en OpenAI (HTTP 429).'
                : status === 404
                  ? `Modelo "${this.modelName}" no disponible en tu cuenta OpenAI (HTTP 404).`
                  : code
                    ? `Error de OpenAI (${code}). Verifica Configuración.`
                    : 'No se pudo obtener respuesta del servicio OpenAI.';
          throw new ExternalServiceError(detail);
        }

        totalTokens += response.usage?.total_tokens ?? 0;
        const assistantMessage = response.choices[0]?.message;
        if (!assistantMessage) break;

        messages.push(assistantMessage);

        const toolCalls = assistantMessage.tool_calls;
        if (!toolCalls || toolCalls.length === 0) {
          return {
            reply: assistantMessage.content?.trim() || BUSINESS_RULES.OUT_OF_SCOPE_FALLBACK,
            provider: this.providerName,
            model: this.modelName,
            tokensUsed: totalTokens,
            toolTraces: [],
          };
        }

        for (const toolCall of toolCalls) {
          if (toolCall.type !== 'function') continue;

          let parsedArgs: Record<string, unknown> = {};
          try {
            const rawParsed = JSON.parse(toolCall.function.arguments || '{}');
            if (rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed)) {
              parsedArgs = rawParsed as Record<string, unknown>;
            }
          } catch {
            messages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: JSON.stringify({ error: 'Argumentos JSON inválidos en tool_call.' }),
            });
            continue;
          }

          this.logger.debug(
            { tool: toolCall.function.name, args: parsedArgs, iteration },
            'OpenAI invocó herramienta autónoma'
          );

          const toolResult = await input.executeTool(toolCall.function.name, parsedArgs);

          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: JSON.stringify(toolResult.output),
          });
        }
      }

      // Respuesta final tras alcanzar el límite de iteraciones de herramientas
      const finalResponse = await this.client.chat.completions.create({
        model: this.modelName,
        ...(isReasoningModel ? {} : { temperature: this.temperature }),
        messages,
      });

      totalTokens += finalResponse.usage?.total_tokens ?? 0;
      const finalText = finalResponse.choices[0]?.message?.content?.trim();

      return {
        reply: finalText || BUSINESS_RULES.OUT_OF_SCOPE_FALLBACK,
        provider: this.providerName,
        model: this.modelName,
        tokensUsed: totalTokens,
        toolTraces: [],
      };
    } catch (error) {
      if (error instanceof ExternalServiceError) throw error;
      this.logger.error({ err: error }, 'Fallo en el ciclo de OpenAILLMProvider');
      throw new ExternalServiceError('Error al comunicarse con OpenAI API.');
    }
  }
}
