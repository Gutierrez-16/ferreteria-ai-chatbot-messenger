import type {
  ILLMProvider,
  LLMGenerateInput,
  LLMGenerateOutput,
} from '../../application/ports/outbound/llm-provider.port.js';
import type { ILogger } from '../../application/ports/outbound/logger.port.js';

/**
 * Decorator / Circuit-Breaker Fallback Pattern:
 * Intenta responder primero con el proveedor IA externo (OpenAI, Google Gemini/Vertex, Groq, OpenRouter).
 * Si la API externa falla (ej. HTTP 429 cuota agotada, 401 clave inválida, timeout o red),
 * degrada automáticamente al motor local con las mismas herramientas reales (Vector DB + MySQL)
 * para que el cliente nunca reciba una pantalla de error.
 */
export class ResilientLLMProvider implements ILLMProvider {
  constructor(
    private readonly primary: ILLMProvider,
    private readonly fallback: ILLMProvider,
    private readonly logger: ILogger
  ) {}

  get providerName(): string {
    return this.primary.providerName;
  }

  get modelName(): string {
    return this.primary.modelName;
  }

  get isRealAI(): boolean {
    return this.primary.isRealAI;
  }

  async generateReply(input: LLMGenerateInput): Promise<LLMGenerateOutput> {
    try {
      return await this.primary.generateReply(input);
    } catch (error) {
      this.logger.warn(
        {
          primaryProvider: this.primary.providerName,
          primaryModel: this.primary.modelName,
          reason: error instanceof Error ? error.message : String(error),
        },
        'Proveedor IA externo no disponible (cuota/auth/red); activando respuesta automática con motor local + Vector DB + MySQL'
      );
      return this.fallback.generateReply(input);
    }
  }
}
