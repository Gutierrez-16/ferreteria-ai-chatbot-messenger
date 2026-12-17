import crypto from 'node:crypto';
import OpenAI from 'openai';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { ILogger } from '../../../application/ports/outbound/logger.port.js';
import type { IndexKnowledgeBaseUseCase } from '../../../application/use-cases/index-knowledge-base.use-case.js';
import {
  isLikelyInvalidKeyFormat,
  resolveAIProviderProfile,
} from '../../ai/ai-provider-resolver.js';
import { EmbeddingProviderFactory } from '../../ai/embedding-provider.factory.js';
import { GoogleGeminiLLMProvider } from '../../ai/google-gemini-llm.provider.js';
import { LLMProviderFactory } from '../../ai/llm-provider.factory.js';
import { LocalSemanticEmbeddingProvider } from '../../ai/local-semantic-embedding.provider.js';
import type {
  RuntimeEmbeddingProviderProxy,
  RuntimeLLMProviderProxy,
} from '../../ai/runtime-provider.proxies.js';
import { ForbiddenError, ValidationError } from '../../../domain/errors/domain-error.js';
import { ConfigSingleton, type AppConfig } from '../../config/env.config.js';
import { assertSafeExternalHttpsUrl } from '../../security/url-safety.js';

export const UpdateSettingsSchema = z.object({
  appName: z.string().trim().min(2).max(120).optional(),
  aiProvider: z
    .enum(['auto', 'openai', 'google', 'groq', 'openrouter', 'custom', 'fallback'])
    .optional(),
  openAIApiKey: z.string().trim().max(320).optional(),
  clearOpenAIApiKey: z.boolean().optional(),
  aiBaseUrl: z.string().trim().max(300).optional(),
  aiChatModel: z.string().trim().max(120).optional(),
  openAIChatModel: z.string().trim().min(2).max(80).optional(),
  openAIEmbeddingModel: z.string().trim().min(2).max(80).optional(),
  openAITemperature: z.coerce.number().min(0).max(1).optional(),
  metaGraphApiVersion: z
    .string()
    .trim()
    .regex(/^v\d+\.\d+$/, { error: 'Formato esperado: v22.0' })
    .optional(),
  metaVerifyToken: z.string().trim().min(4).max(160).optional(),
  metaAppSecret: z.string().trim().max(200).optional(),
  clearMetaAppSecret: z.boolean().optional(),
  metaPageAccessToken: z.string().trim().max(400).optional(),
  clearMetaPageAccessToken: z.boolean().optional(),
  metaEnforceSignature: z.boolean().optional(),
  metaWebhookEnabled: z.boolean().optional(),
  regenerateWebhookId: z.boolean().optional(),
});

export const TestOpenAISchema = z.object({
  apiKey: z.string().trim().max(320).optional(),
  baseUrl: z.string().trim().max(300).optional(),
  model: z.string().trim().max(120).optional(),
  aiProvider: z
    .enum(['auto', 'openai', 'google', 'groq', 'openrouter', 'custom', 'fallback'])
    .optional(),
});

function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length < 8) return '••••••••';
  return `••••${secret.slice(-4)}`;
}

export class SettingsController {
  constructor(
    private readonly llmProxy: RuntimeLLMProviderProxy,
    private readonly embeddingProxy: RuntimeEmbeddingProviderProxy,
    private readonly indexKnowledgeBaseUseCase: IndexKnowledgeBaseUseCase,
    private readonly logger: ILogger
  ) {}

  private resolveWebhookUrl(req: Request, cfg: AppConfig): string {
    if (!cfg.META_WEBHOOK_ENABLED || !cfg.META_WEBHOOK_ID) {
      return '';
    }
    // Express resuelve req.protocol y host de forma segura según TRUST_PROXY sin confiar en headers arbitrarios
    const protocol = req.protocol === 'https' ? 'https' : 'http';
    const rawHost = (req.get('host') || `localhost:${cfg.PORT}`).replace(/[^a-zA-Z0-9.:-]/g, '');
    const host = rawHost || `localhost:${cfg.PORT}`;
    return `${protocol}://${host}/webhook/messenger/${cfg.META_WEBHOOK_ID}`;
  }

  getSettings = (req: Request, res: Response): void => {
    const cfg = ConfigSingleton.getInstance();

    res.status(200).json({
      status: 'ok',
      data: this.serializeSafeSettings(cfg, this.resolveWebhookUrl(req, cfg)),
    });
  };

  updateSettings = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof UpdateSettingsSchema>;
    const prevCfg = ConfigSingleton.getInstance();
    const prevEmbeddingDimensions = this.embeddingProxy.dimensions;
    const prevEmbeddingProvider = this.embeddingProxy.providerName;

    if (body.metaEnforceSignature === false && prevCfg.NODE_ENV === 'production') {
      throw new ForbiddenError(
        'No se permite desactivar la validación criptográfica X-Hub-Signature-256 en producción.'
      );
    }

    let safeAiBaseUrl: string | undefined;
    if (body.aiBaseUrl !== undefined) {
      const trimmedBase = body.aiBaseUrl.trim();
      if (trimmedBase.length > 0) {
        safeAiBaseUrl = await assertSafeExternalHttpsUrl(trimmedBase);
        const baseChanged = safeAiBaseUrl !== (prevCfg.AI_BASE_URL || '').trim().replace(/\/+$/, '');
        if (baseChanged && !body.openAIApiKey && !body.clearOpenAIApiKey && prevCfg.OPENAI_API_KEY) {
          throw new ValidationError(
            'Por seguridad, al cambiar la URL base externa debes enviar la nueva API Key en la misma solicitud.'
          );
        }
      } else {
        safeAiBaseUrl = '';
      }
    }

    const envUpdates: Record<string, string> = {};
    if (body.appName !== undefined) envUpdates.APP_NAME = body.appName;
    if (body.aiProvider !== undefined) envUpdates.AI_PROVIDER = body.aiProvider;
    if (body.clearOpenAIApiKey) {
      envUpdates.OPENAI_API_KEY = '';
      envUpdates.AI_BASE_URL = '';
      envUpdates.AI_CHAT_MODEL = '';
    } else if (body.openAIApiKey && body.openAIApiKey.length > 0) {
      envUpdates.OPENAI_API_KEY = body.openAIApiKey;
    }
    if (safeAiBaseUrl !== undefined) envUpdates.AI_BASE_URL = safeAiBaseUrl;
    if (body.aiChatModel !== undefined) envUpdates.AI_CHAT_MODEL = body.aiChatModel;
    if (body.openAIChatModel !== undefined) envUpdates.OPENAI_CHAT_MODEL = body.openAIChatModel;
    if (body.openAIEmbeddingModel !== undefined) {
      envUpdates.OPENAI_EMBEDDING_MODEL = body.openAIEmbeddingModel;
    }
    if (body.openAITemperature !== undefined) {
      envUpdates.OPENAI_TEMPERATURE = String(body.openAITemperature);
    }

    if (body.metaGraphApiVersion !== undefined) {
      envUpdates.META_GRAPH_API_VERSION = body.metaGraphApiVersion;
    }
    if (body.metaVerifyToken !== undefined) envUpdates.META_VERIFY_TOKEN = body.metaVerifyToken;
    if (body.clearMetaAppSecret) {
      envUpdates.META_APP_SECRET = '';
    } else if (body.metaAppSecret && body.metaAppSecret.length > 0) {
      envUpdates.META_APP_SECRET = body.metaAppSecret;
    }
    if (body.clearMetaPageAccessToken) {
      envUpdates.META_PAGE_ACCESS_TOKEN = '';
    } else if (body.metaPageAccessToken && body.metaPageAccessToken.length > 0) {
      envUpdates.META_PAGE_ACCESS_TOKEN = body.metaPageAccessToken;
    }
    if (body.metaEnforceSignature !== undefined) {
      envUpdates.META_ENFORCE_SIGNATURE = String(body.metaEnforceSignature);
    }
    const shouldEnableWebhook =
      body.metaWebhookEnabled === true ||
      (body.metaWebhookEnabled === undefined &&
        (body.metaVerifyToken !== undefined ||
          body.metaAppSecret !== undefined ||
          body.metaPageAccessToken !== undefined ||
          body.regenerateWebhookId === true));

    if (body.metaWebhookEnabled !== undefined) {
      envUpdates.META_WEBHOOK_ENABLED = String(body.metaWebhookEnabled);
    } else if (shouldEnableWebhook) {
      // Al guardar credenciales o regenerar URL desde /configuracion, habilita el webhook automáticamente
      envUpdates.META_WEBHOOK_ENABLED = 'true';
    }

    if (body.regenerateWebhookId === true || (shouldEnableWebhook && !prevCfg.META_WEBHOOK_ID)) {
      envUpdates.META_WEBHOOK_ID = `wh_${crypto.randomBytes(12).toString('hex')}`;
    }

    const nextCfg = await ConfigSingleton.persistAndReload(envUpdates);

    // Hot-reload de estrategias AI sin reiniciar el servidor
    const nextLLM = LLMProviderFactory.create(nextCfg, this.logger);
    const nextEmbedding = EmbeddingProviderFactory.create(nextCfg, this.logger);
    this.llmProxy.swap(nextLLM);
    this.embeddingProxy.swap(nextEmbedding);

    let reindexed = false;
    if (
      nextEmbedding.dimensions !== prevEmbeddingDimensions ||
      nextEmbedding.providerName !== prevEmbeddingProvider ||
      nextCfg.OPENAI_EMBEDDING_MODEL !== prevCfg.OPENAI_EMBEDDING_MODEL
    ) {
      try {
        await this.indexKnowledgeBaseUseCase.execute();
        reindexed = true;
      } catch (err) {
        this.logger.warn(
          { err },
          'Embeddings externos no disponibles (cuota/auth); manteniendo LocalSemanticEmbeddingProvider (384d) para RAG estable'
        );
        this.embeddingProxy.swap(new LocalSemanticEmbeddingProvider());
        try {
          await this.indexKnowledgeBaseUseCase.execute();
          reindexed = true;
        } catch (fallbackErr) {
          this.logger.warn({ err: fallbackErr }, 'Fallo al reindexar fallback vectorial local');
        }
      }
    }

    res.status(200).json({
      status: 'ok',
      data: {
        settings: this.serializeSafeSettings(nextCfg, this.resolveWebhookUrl(req, nextCfg)),
        reindexedVectorDb: reindexed,
        activeLLM: {
          provider: this.llmProxy.providerName,
          model: this.llmProxy.modelName,
          isRealAI: this.llmProxy.isRealAI,
        },
      },
    });
  };

  testOpenAIConnection = async (req: Request, res: Response): Promise<void> => {
    const body = (req.body ?? {}) as z.infer<typeof TestOpenAISchema>;
    const cfg = ConfigSingleton.getInstance();
    const requestedBaseUrl = body.baseUrl !== undefined ? body.baseUrl.trim() : cfg.AI_BASE_URL;
    const savedBaseUrl = (cfg.AI_BASE_URL || '').trim().replace(/\/+$/, '');
    let baseUrl = '';

    if (requestedBaseUrl) {
      baseUrl = await assertSafeExternalHttpsUrl(requestedBaseUrl);
    }

    // Defensa anti-exfiltración: jamás enviar la API Key almacenada a un baseUrl suministrado por el cliente
    if (baseUrl && baseUrl !== savedBaseUrl && !body.apiKey?.trim()) {
      res.status(400).json({
        status: 'error',
        error: {
          code: 'API_KEY_REQUIRED_FOR_CUSTOM_BASE_URL',
          message:
            'Por seguridad, debes enviar explícitamente la API Key cuando pruebas una URL base personalizada.',
        },
      });
      return;
    }

    const apiKey = body.apiKey?.trim() || cfg.OPENAI_API_KEY;
    const customModel = body.model !== undefined ? body.model.trim() : cfg.AI_CHAT_MODEL;
    const explicitProvider = body.aiProvider ?? cfg.AI_PROVIDER;

    if (!apiKey) {
      res.status(400).json({
        status: 'error',
        error: {
          code: 'MISSING_API_KEY',
          message:
            'Pega una API Key válida (OpenAI sk-..., Google Gemini AIza..., Vertex AI AQ...., Groq gsk_... u OpenRouter sk-or-...).',
        },
      });
      return;
    }

    const formatHint = isLikelyInvalidKeyFormat(apiKey, baseUrl);
    if (formatHint) {
      res.status(400).json({
        status: 'error',
        error: {
          code: 'UNRECOGNIZED_API_KEY_FORMAT',
          message: formatHint,
        },
      });
      return;
    }

    const profile = resolveAIProviderProfile({
      apiKey,
      explicitProvider: explicitProvider === 'fallback' ? 'auto' : explicitProvider,
      customBaseUrl: baseUrl,
      customModel,
      defaultOpenAIModel: cfg.OPENAI_CHAT_MODEL,
    });

    const startedAt = Date.now();
    try {
      if (profile.kind === 'google-vertex' || profile.kind === 'google-gemini') {
        const result = await GoogleGeminiLLMProvider.testConnection(
          profile.apiKey,
          profile.kind,
          profile.model
        );
        res.status(200).json({
          status: 'ok',
          data: {
            connected: true,
            provider: profile.displayName,
            model: result.model,
            reply: result.reply,
            latencyMs: Date.now() - startedAt,
          },
        });
        return;
      }

      const client = new OpenAI({
        apiKey: profile.apiKey,
        timeout: 15_000,
        ...(profile.baseURL ? { baseURL: profile.baseURL } : {}),
      });
      const completion = await client.chat.completions.create({
        model: profile.model,
        max_completion_tokens: 16,
        messages: [{ role: 'user', content: 'Responde solo: OK' }],
      });

      res.status(200).json({
        status: 'ok',
        data: {
          connected: true,
          provider: profile.displayName,
          model: completion.model || profile.model,
          reply: completion.choices[0]?.message?.content?.trim() || 'OK',
          latencyMs: Date.now() - startedAt,
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error conectando con el proveedor IA';
      res.status(400).json({
        status: 'error',
        error: {
          code: 'AI_CONNECTION_FAILED',
          message:
            cfg.NODE_ENV === 'production'
              ? `No se pudo autenticar con ${profile.displayName}.`
              : `${profile.displayName}: ${msg}`,
        },
      });
    }
  };

  private serializeSafeSettings(cfg: AppConfig, webhookUrl: string) {
    const profile = resolveAIProviderProfile({
      apiKey: cfg.OPENAI_API_KEY,
      explicitProvider: cfg.AI_PROVIDER,
      customBaseUrl: cfg.AI_BASE_URL,
      customModel: cfg.AI_CHAT_MODEL,
      defaultOpenAIModel: cfg.OPENAI_CHAT_MODEL,
    });

    return {
      appName: cfg.APP_NAME,
      port: cfg.PORT,
      environment: cfg.NODE_ENV,
      aiProvider: cfg.AI_PROVIDER,
      detectedProviderName: profile.displayName,
      detectedProviderKind: profile.kind,
      aiBaseUrl: cfg.AI_BASE_URL,
      aiChatModel: cfg.AI_CHAT_MODEL,
      hasOpenAIKey: Boolean(cfg.OPENAI_API_KEY),
      openAIKeyPreview: maskSecret(cfg.OPENAI_API_KEY),
      openAIChatModel: cfg.OPENAI_CHAT_MODEL,
      openAIEmbeddingModel: cfg.OPENAI_EMBEDDING_MODEL,
      openAITemperature: cfg.OPENAI_TEMPERATURE,
      activeLLMProvider: this.llmProxy.providerName,
      activeLLMModel: this.llmProxy.modelName,
      usingLiveOpenAI: this.llmProxy.isRealAI,
      activeEmbeddingProvider: this.embeddingProxy.providerName,
      activeEmbeddingModel: this.embeddingProxy.modelName,
      activeEmbeddingDimensions: this.embeddingProxy.dimensions,
      metaGraphApiVersion: cfg.META_GRAPH_API_VERSION,
      metaVerifyToken: '',
      metaVerifyTokenPreview: maskSecret(cfg.META_VERIFY_TOKEN),
      hasMetaVerifyToken: Boolean(cfg.META_VERIFY_TOKEN),
      hasMetaAppSecret: Boolean(cfg.META_APP_SECRET),
      metaAppSecretPreview: maskSecret(cfg.META_APP_SECRET),
      hasMetaPageAccessToken: Boolean(cfg.META_PAGE_ACCESS_TOKEN),
      metaPageAccessTokenPreview: maskSecret(cfg.META_PAGE_ACCESS_TOKEN),
      metaEnforceSignature: cfg.META_ENFORCE_SIGNATURE,
      metaWebhookEnabled: cfg.META_WEBHOOK_ENABLED,
      metaWebhookId: cfg.META_WEBHOOK_ENABLED ? cfg.META_WEBHOOK_ID : '',
      webhookUrl,
    };
  }
}
