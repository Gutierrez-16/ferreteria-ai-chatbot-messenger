import type {
  ILLMProvider,
  LLMGenerateInput,
  LLMGenerateOutput,
} from '../../application/ports/outbound/llm-provider.port.js';
import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import { BUSINESS_RULES } from '../../domain/constants/business-rules.js';
import { ExternalServiceError } from '../../domain/errors/domain-error.js';

type GeminiMode = 'google-vertex' | 'google-gemini';

interface GeminiPart {
  text?: string;
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
  thoughtSignature?: string;
  [key: string]: unknown;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: GeminiContent;
    finishReason?: string;
  }>;
  usageMetadata?: {
    totalTokenCount?: number;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function sanitizeJsonSchemaForGemini(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(sanitizeJsonSchemaForGemini);
  }
  if (!node || typeof node !== 'object') {
    return node;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === 'additionalProperties' || k === '$schema') continue;
    out[k] = sanitizeJsonSchemaForGemini(v);
  }
  return out;
}

function buildGeminiEndpoint(mode: GeminiMode, model: string): string {
  const safeModel = encodeURIComponent(model);
  if (mode === 'google-vertex') {
    return `https://aiplatform.googleapis.com/v1/publishers/google/models/${safeModel}:generateContent`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent`;
}

/**
 * Strategy Adapter: Proveedor nativo para Google Gemini (AI Studio `AIza...`)
 * y Google Vertex AI Express Mode (`AQ....`) con Function Calling autónomo completo.
 */
export class GoogleGeminiLLMProvider implements ILLMProvider {
  readonly providerName: string;
  readonly modelName: string;
  readonly isRealAI = true;

  constructor(
    private readonly apiKey: string,
    private readonly mode: GeminiMode,
    modelName: string,
    private readonly temperature: number,
    private readonly logger: ILogger
  ) {
    this.providerName = mode;
    this.modelName = modelName;
  }

  static async testConnection(
    apiKey: string,
    mode: GeminiMode,
    modelName: string
  ): Promise<{ model: string; reply: string }> {
    const endpoint = buildGeminiEndpoint(mode, modelName);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Responde solo: OK' }] }],
        generationConfig: { maxOutputTokens: 16, temperature: 0 },
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await res.json().catch(() => null)) as GeminiApiResponse | null;
    if (!res.ok) {
      const apiMsg = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(
        `Google ${mode === 'google-vertex' ? 'Vertex AI Express' : 'Gemini'} (${res.status}): ${apiMsg}`
      );
    }

    const reply =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() || 'OK';
    return { model: modelName, reply };
  }

  async generateReply(input: LLMGenerateInput): Promise<LLMGenerateOutput> {
    const endpoint = buildGeminiEndpoint(this.mode, this.modelName);

    const contents: GeminiContent[] = [
      ...input.history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
          parts: [{ text: m.content }],
        })),
      {
        role: 'user',
        parts: [{ text: input.userMessage }],
      },
    ];

    const functionDeclarations = input.tools.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: sanitizeJsonSchemaForGemini(t.parameters),
    }));

    let totalTokens = 0;

    try {
      for (let iteration = 0; iteration < input.maxToolIterations; iteration++) {
        const payload: Record<string, unknown> = {
          systemInstruction: { parts: [{ text: input.systemPrompt }] },
          contents,
          generationConfig: {
            temperature: this.temperature,
          },
        };

        if (functionDeclarations.length > 0) {
          payload.tools = [{ functionDeclarations }];
          payload.toolConfig = {
            functionCallingConfig: { mode: 'AUTO' },
          };
        }

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(30_000),
        });

        const data = (await response.json().catch(() => null)) as GeminiApiResponse | null;

        if (!response.ok) {
          this.logger.error(
            { status: response.status, error: data?.error, mode: this.mode },
            'Error invocando Google Gemini / Vertex AI'
          );
          const detail =
            response.status === 401 || response.status === 403
              ? `API Key de Google rechazada (HTTP ${response.status}). Verifica Configuración.`
              : response.status === 429
                ? 'Cuota temporal agotada en Google Gemini / Vertex AI (HTTP 429).'
                : data?.error?.message || `Error de Google AI (HTTP ${response.status}).`;
          throw new ExternalServiceError(detail);
        }

        totalTokens += data?.usageMetadata?.totalTokenCount ?? 0;
        const candidateContent = data?.candidates?.[0]?.content;
        const parts = candidateContent?.parts ?? [];

        const functionCalls = parts.filter(
          (p): p is GeminiPart & { functionCall: { name: string; args?: Record<string, unknown> } } =>
            Boolean(p.functionCall?.name)
        );

        if (functionCalls.length === 0) {
          const textReply = parts
            .map((p) => p.text ?? '')
            .join('')
            .trim();
          return {
            reply: textReply || BUSINESS_RULES.OUT_OF_SCOPE_FALLBACK,
            provider: this.providerName,
            model: this.modelName,
            tokensUsed: totalTokens,
            toolTraces: [],
          };
        }

        contents.push({
          role: 'model',
          parts,
        });

        const responseParts: GeminiPart[] = [];
        for (const fcPart of functionCalls) {
          const toolName = fcPart.functionCall.name;
          const toolArgs =
            fcPart.functionCall.args && typeof fcPart.functionCall.args === 'object'
              ? fcPart.functionCall.args
              : {};

          this.logger.debug(
            { tool: toolName, args: toolArgs, iteration, mode: this.mode },
            'Google Gemini invocó herramienta autónoma'
          );

          const toolResult = await input.executeTool(toolName, toolArgs);
          responseParts.push({
            functionResponse: {
              name: toolName,
              response: { result: toolResult.output },
            },
          });
        }

        contents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      // Respuesta final tras límite de iteraciones
      const finalRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: input.systemPrompt }] },
          contents,
          generationConfig: { temperature: this.temperature },
        }),
        signal: AbortSignal.timeout(30_000),
      });

      const finalData = (await finalRes.json().catch(() => null)) as GeminiApiResponse | null;
      totalTokens += finalData?.usageMetadata?.totalTokenCount ?? 0;
      const finalText =
        finalData?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('')
          .trim() || BUSINESS_RULES.OUT_OF_SCOPE_FALLBACK;

      return {
        reply: finalText,
        provider: this.providerName,
        model: this.modelName,
        tokensUsed: totalTokens,
        toolTraces: [],
      };
    } catch (error) {
      if (error instanceof ExternalServiceError) throw error;
      this.logger.error({ err: error }, 'Fallo en el ciclo de GoogleGeminiLLMProvider');
      throw new ExternalServiceError('Error al comunicarse con la API de Google AI.');
    }
  }
}
