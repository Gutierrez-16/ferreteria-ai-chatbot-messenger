import type { ILLMProvider } from '../../application/ports/outbound/llm-provider.port.js';
import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import type { AppConfig } from '../config/env.config.js';
import { resolveAIProviderProfile } from './ai-provider-resolver.js';
import { GoogleGeminiLLMProvider } from './google-gemini-llm.provider.js';
import { HeuristicFallbackLLMProvider } from './heuristic-fallback-llm.provider.js';
import { OpenAILLMProvider } from './openai-llm.provider.js';
import { ResilientLLMProvider } from './resilient-llm.provider.js';

/**
 * Factory Pattern: instancia la estrategia LLM adecuada (OpenAI, Google Gemini/Vertex,
 * Groq, OpenRouter, Custom OpenAI-compatible o Fallback local) envuelta en ResilientLLMProvider
 * para garantizar continuidad del servicio ante cuota agotada (429) o fallos de red.
 */
export class LLMProviderFactory {
  static create(config: AppConfig, logger: ILogger): ILLMProvider {
    const fallbackProvider = new HeuristicFallbackLLMProvider();
    const profile = resolveAIProviderProfile({
      apiKey: config.OPENAI_API_KEY,
      explicitProvider: config.AI_PROVIDER,
      customBaseUrl: config.AI_BASE_URL,
      customModel: config.AI_CHAT_MODEL,
      defaultOpenAIModel: config.OPENAI_CHAT_MODEL,
    });

    if (profile.kind === 'fallback') {
      logger.warn(
        'API Key de IA no configurada: usando HeuristicFallbackLLMProvider (modo offline con herramientas reales)'
      );
      return fallbackProvider;
    }

    let primary: ILLMProvider;
    if (profile.kind === 'google-vertex' || profile.kind === 'google-gemini') {
      logger.info(
        { provider: profile.kind, model: profile.model },
        'Usando GoogleGeminiLLMProvider (con fallback automático resiliente)'
      );
      primary = new GoogleGeminiLLMProvider(
        profile.apiKey,
        profile.kind,
        profile.model,
        config.OPENAI_TEMPERATURE,
        logger
      );
    } else {
      logger.info(
        { provider: profile.kind, model: profile.model, hasCustomBaseUrl: Boolean(profile.baseURL) },
        'Usando OpenAILLMProvider (con fallback automático resiliente)'
      );
      primary = new OpenAILLMProvider(
        profile.apiKey,
        profile.model,
        config.OPENAI_TEMPERATURE,
        logger,
        {
          baseURL: profile.baseURL,
          providerName: profile.kind,
        }
      );
    }

    return new ResilientLLMProvider(primary, fallbackProvider, logger);
  }
}
