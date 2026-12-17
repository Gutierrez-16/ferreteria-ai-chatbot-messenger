import type { IEmbeddingProvider } from '../../application/ports/outbound/embedding-provider.port.js';
import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import type { AppConfig } from '../config/env.config.js';
import { resolveAIProviderProfile } from './ai-provider-resolver.js';
import { LocalSemanticEmbeddingProvider } from './local-semantic-embedding.provider.js';
import { OpenAIEmbeddingProvider } from './openai-embedding.provider.js';

/**
 * Factory Pattern: usa OpenAI Embeddings cuando la API Key pertenece a OpenAI (`sk-...`);
 * para otros proveedores (Google Vertex/Gemini, Groq, OpenRouter, Custom) o modo offline
 * usa LocalSemanticEmbeddingProvider (384d) para garantizar RAG instantáneo sin fallos de cuota.
 */
export class EmbeddingProviderFactory {
  static create(config: AppConfig, logger: ILogger): IEmbeddingProvider {
    const profile = resolveAIProviderProfile({
      apiKey: config.OPENAI_API_KEY,
      explicitProvider: config.AI_PROVIDER,
      customBaseUrl: config.AI_BASE_URL,
      customModel: config.AI_CHAT_MODEL,
      defaultOpenAIModel: config.OPENAI_CHAT_MODEL,
    });

    if (profile.supportsOpenAIEmbeddings && profile.apiKey) {
      logger.info({ model: config.OPENAI_EMBEDDING_MODEL }, 'Usando OpenAIEmbeddingProvider');
      return new OpenAIEmbeddingProvider(profile.apiKey, config.OPENAI_EMBEDDING_MODEL);
    }

    logger.info(
      { aiProvider: profile.kind },
      'Usando LocalSemanticEmbeddingProvider (384d) para búsqueda vectorial RAG local'
    );
    return new LocalSemanticEmbeddingProvider();
  }
}
