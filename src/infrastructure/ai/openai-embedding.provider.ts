import OpenAI from 'openai';
import type { IEmbeddingProvider } from '../../application/ports/outbound/embedding-provider.port.js';
import { ExternalServiceError } from '../../domain/errors/domain-error.js';

/**
 * Strategy Adapter: Genera embeddings semánticos mediante la API oficial de OpenAI (text-embedding-3-small).
 */
export class OpenAIEmbeddingProvider implements IEmbeddingProvider {
  readonly providerName = 'openai';
  readonly modelName: string;
  readonly dimensions: number;
  private readonly client: OpenAI;

  constructor(apiKey: string, modelName = 'text-embedding-3-small') {
    this.client = new OpenAI({ apiKey });
    this.modelName = modelName;
    this.dimensions = modelName.includes('3-large') ? 3072 : 1536;
  }

  async embedText(text: string): Promise<number[]> {
    const [vector] = await this.embedBatch([text]);
    if (!vector) {
      throw new ExternalServiceError('OpenAI no devolvió un vector de embedding válido.');
    }
    return vector;
  }

  async embedBatch(texts: readonly string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    try {
      const response = await this.client.embeddings.create({
        model: this.modelName,
        input: Array.from(texts),
        encoding_format: 'float',
      });

      return response.data
        .slice()
        .sort((a, b) => a.index - b.index)
        .map((item) => item.embedding);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error llamando a OpenAI Embeddings API';
      throw new ExternalServiceError(`OpenAI Embeddings error: ${msg}`);
    }
  }
}
