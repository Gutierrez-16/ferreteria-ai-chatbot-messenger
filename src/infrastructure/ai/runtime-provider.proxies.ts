import type { IEmbeddingProvider } from '../../application/ports/outbound/embedding-provider.port.js';
import type {
  ILLMProvider,
  LLMGenerateInput,
  LLMGenerateOutput,
} from '../../application/ports/outbound/llm-provider.port.js';

/**
 * Proxy Pattern: permite intercambiar la estrategia LLM en tiempo de ejecución
 * cuando el usuario actualiza su OPENAI_API_KEY o modelo en la vista Configuración.
 */
export class RuntimeLLMProviderProxy implements ILLMProvider {
  constructor(private delegate: ILLMProvider) {}

  swap(next: ILLMProvider): void {
    this.delegate = next;
  }

  get providerName(): string {
    return this.delegate.providerName;
  }

  get modelName(): string {
    return this.delegate.modelName;
  }

  get isRealAI(): boolean {
    return this.delegate.isRealAI;
  }

  generateReply(input: LLMGenerateInput): Promise<LLMGenerateOutput> {
    return this.delegate.generateReply(input);
  }
}

/**
 * Proxy Pattern: permite intercambiar la estrategia de Embeddings en caliente.
 */
export class RuntimeEmbeddingProviderProxy implements IEmbeddingProvider {
  constructor(private delegate: IEmbeddingProvider) {}

  swap(next: IEmbeddingProvider): void {
    this.delegate = next;
  }

  get providerName(): string {
    return this.delegate.providerName;
  }

  get modelName(): string {
    return this.delegate.modelName;
  }

  get dimensions(): number {
    return this.delegate.dimensions;
  }

  embedText(text: string): Promise<number[]> {
    return this.delegate.embedText(text);
  }

  embedBatch(texts: readonly string[]): Promise<number[][]> {
    return this.delegate.embedBatch(texts);
  }
}
