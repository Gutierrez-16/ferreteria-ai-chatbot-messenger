import type { AppConfig } from '../config/env.config.js';

export type ResolvedAIProviderKind =
  | 'openai'
  | 'google-vertex'
  | 'google-gemini'
  | 'groq'
  | 'openrouter'
  | 'custom'
  | 'fallback';

export interface ResolvedAIProviderProfile {
  readonly kind: ResolvedAIProviderKind;
  readonly displayName: string;
  readonly apiKey: string;
  readonly model: string;
  readonly baseURL?: string;
  readonly supportsOpenAIEmbeddings: boolean;
}

export function detectProviderKindFromKey(
  apiKey: string,
  explicitProvider: AppConfig['AI_PROVIDER'] = 'auto',
  customBaseUrl = ''
): ResolvedAIProviderKind {
  const key = apiKey.trim();
  const baseUrl = customBaseUrl.trim();

  if (explicitProvider === 'fallback' || key.length < 10) {
    return 'fallback';
  }

  if (explicitProvider === 'custom' || baseUrl.length > 0) {
    return 'custom';
  }

  if (key.startsWith('AQ.') || key.startsWith('AIza')) {
    return 'google-gemini';
  }

  if (key.startsWith('sk-or-')) {
    return 'openrouter';
  }

  if (key.startsWith('gsk_')) {
    return 'groq';
  }

  if (explicitProvider === 'google') {
    return key.startsWith('AIza') ? 'google-gemini' : 'google-vertex';
  }

  if (explicitProvider === 'groq') {
    return 'groq';
  }

  if (explicitProvider === 'openrouter') {
    return 'openrouter';
  }

  return 'openai';
}

export function resolveAIProviderProfile(params: {
  apiKey: string;
  explicitProvider?: AppConfig['AI_PROVIDER'];
  customBaseUrl?: string;
  customModel?: string;
  defaultOpenAIModel?: string;
}): ResolvedAIProviderProfile {
  const apiKey = params.apiKey.trim();
  const customBaseUrl = (params.customBaseUrl ?? '').trim();
  const customModel = (params.customModel ?? '').trim();
  const defaultOpenAIModel = (params.defaultOpenAIModel ?? 'gpt-4o-mini').trim() || 'gpt-4o-mini';

  const kind = detectProviderKindFromKey(apiKey, params.explicitProvider ?? 'auto', customBaseUrl);

  switch (kind) {
    case 'google-vertex':
      return {
        kind,
        displayName: 'Google Gemini (Vertex)',
        apiKey,
        model: customModel || 'gemini-flash-lite-latest',
        supportsOpenAIEmbeddings: false,
      };
    case 'google-gemini':
      return {
        kind,
        displayName: 'Google Gemini',
        apiKey,
        model: customModel || 'gemini-flash-lite-latest',
        supportsOpenAIEmbeddings: false,
      };
    case 'groq':
      return {
        kind,
        displayName: 'Groq',
        apiKey,
        model: customModel || 'llama-3.3-70b-versatile',
        baseURL: 'https://api.groq.com/openai/v1',
        supportsOpenAIEmbeddings: false,
      };
    case 'openrouter':
      return {
        kind,
        displayName: 'OpenRouter',
        apiKey,
        model: customModel || 'openai/gpt-4o-mini',
        baseURL: 'https://openrouter.ai/api/v1',
        supportsOpenAIEmbeddings: false,
      };
    case 'custom':
      return {
        kind,
        displayName: 'API Compatible OpenAI',
        apiKey,
        model: customModel || defaultOpenAIModel,
        baseURL: customBaseUrl,
        supportsOpenAIEmbeddings: false,
      };
    case 'openai':
      return {
        kind,
        displayName: 'OpenAI',
        apiKey,
        model: customModel || defaultOpenAIModel,
        supportsOpenAIEmbeddings: apiKey.startsWith('sk-') && !apiKey.startsWith('sk-or-'),
      };
    default:
      return {
        kind: 'fallback',
        displayName: 'Local Fallback',
        apiKey: '',
        model: 'ferreteria-autonomous-nlu-v1',
        supportsOpenAIEmbeddings: false,
      };
  }
}

export function isLikelyInvalidKeyFormat(apiKey: string, customBaseUrl = ''): string | null {
  const key = apiKey.trim();
  if (!key || customBaseUrl.trim()) return null;

  const validPrefix =
    key.startsWith('sk-') ||
    key.startsWith('AIza') ||
    key.startsWith('AQ.') ||
    key.startsWith('gsk_');

  if (!validPrefix) {
    return (
      `El prefijo de esta clave ("${key.slice(0, 6)}...") no coincide con OpenAI (sk-...), ` +
      `Google Gemini (AIza...), Google Vertex AI Express (AQ....), Groq (gsk_...) ni OpenRouter (sk-or-...). ` +
      `Si usas otro proveedor compatible con OpenAI, indica su URL Base.`
    );
  }
  return null;
}
