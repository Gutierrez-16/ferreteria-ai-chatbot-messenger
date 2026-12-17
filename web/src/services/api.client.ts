import type {
  AdminAuthStatus,
  ApiEnvelope,
  ChatResponseData,
  ConversationSummary,
  FaqsAndStatsResponse,
  HealthData,
  OrderRecord,
  ProductItem,
  SemanticSearchResponse,
  SettingsData,
  SimulateWebhookData,
  StoredMessage,
  UpdateSettingsPayload,
} from '@/types/api';

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = 'API_ERROR', status = 500) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
  }
}

const ACCESS_TOKEN_STORAGE_KEY = 'ferreteria_access_token';

function getStoredAccessToken(): string {
  try {
    return window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredAccessToken();
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;

  if (response.status === 401 && url !== '/api/auth/login' && url !== '/api/auth/register') {
    try {
      window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    } catch {
      // noop
    }
  }

  if (!response.ok || !payload || payload.status === 'error') {
    throw new ApiClientError(
      payload?.error?.message ?? `Error HTTP ${response.status}`,
      payload?.error?.code ?? 'HTTP_ERROR',
      response.status
    );
  }

  return payload.data as T;
}

export const apiClient = {
  setAccessToken: (token: string) => {
    try {
      const cleaned = token.trim();
      if (cleaned) window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, cleaned);
      else window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    } catch {
      // noop
    }
  },

  clearAccessToken: () => {
    try {
      window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    } catch {
      // noop
    }
  },

  getAuthStatus: () => requestJson<AdminAuthStatus>('/api/auth/status'),

  registerAdmin: (payload: { username: string; password: string }) =>
    requestJson<AdminAuthStatus>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginAdmin: (payload: { username: string; password: string }) =>
    requestJson<AdminAuthStatus>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logoutAdmin: () =>
    requestJson<{ authenticated: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getHealth: () => requestJson<HealthData>('/api/health'),

  getSettings: () => requestJson<SettingsData>('/api/settings'),

  updateSettings: (payload: UpdateSettingsPayload) =>
    requestJson<{
      settings: SettingsData;
      reindexedVectorDb: boolean;
      activeLLM: { provider: string; model: string; isRealAI: boolean };
    }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testOpenAI: (payload: {
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    aiProvider?: string;
  }) =>
    requestJson<{
      connected: boolean;
      provider: string;
      model: string;
      reply: string;
      latencyMs: number;
    }>('/api/settings/test-openai', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendMessage: (payload: { userId: string; message: string; channel?: 'web' | 'messenger' | 'api' }) =>
    requestJson<ChatResponseData>('/api/chat/message', {
      method: 'POST',
      body: JSON.stringify({ channel: 'web', ...payload }),
    }),

  resetConversation: (userId: string) =>
    requestJson<{ conversationId: number; userId: number; isFirstInteraction: boolean }>(
      '/api/chat/reset',
      {
        method: 'POST',
        body: JSON.stringify({ userId, channel: 'web' }),
      }
    ),

  listConversations: (limit = 25) =>
    requestJson<ConversationSummary[]>(`/api/chat/conversations?limit=${limit}`),

  getConversationMessages: (conversationId: number) =>
    requestJson<{ conversation: unknown; messages: StoredMessage[] }>(
      `/api/chat/conversations/${conversationId}/messages`
    ),

  listProducts: (query = '') => {
    const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
    return requestJson<ProductItem[]>(`/api/products${qs}`);
  },

  updateProduct: (id: number, patch: { price?: number; stock?: number; description?: string }) =>
    requestJson<ProductItem>(`/api/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  resetDemoStock: () =>
    requestJson<{ message: string; products: ProductItem[] }>('/api/admin/reset-demo-stock', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  listOrders: (limit = 100) => requestJson<OrderRecord[]>(`/api/orders?limit=${limit}`),

  getFaqsAndStats: () => requestJson<FaqsAndStatsResponse>('/api/faqs'),

  createFaq: (payload: { category: 'productos' | 'servicios' | 'horarios'; question: string; answer: string }) =>
    requestJson<{ faq: unknown; vectorIndex: { indexedCount: number; dimensions: number } }>('/api/faqs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteFaq: (id: number) =>
    requestJson<{ deletedId: number }>(`/api/faqs/${id}`, {
      method: 'DELETE',
    }),

  searchFaqs: (query: string, topK = 4) =>
    requestJson<SemanticSearchResponse>('/api/faqs/search', {
      method: 'POST',
      body: JSON.stringify({ query, topK }),
    }),

  reindexFaqs: () =>
    requestJson<{
      indexedCount: number;
      vectorDriver: string;
      embeddingProvider: string;
      embeddingModel: string;
      dimensions: number;
      syncedAt: string;
    }>('/api/faqs/reindex', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  testMetaHandshake: async (
    verifyToken: string,
    webhookId?: string
  ): Promise<{ status: number; body: string }> => {
    const challenge = 'META_CHALLENGE_OK_2026';
    const basePath = webhookId
      ? `/webhook/messenger/${encodeURIComponent(webhookId)}`
      : '/webhook/messenger';
    const url = `${basePath}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(
      verifyToken
    )}&hub.challenge=${encodeURIComponent(challenge)}`;
    const res = await fetch(url);
    const body = await res.text();
    return { status: res.status, body };
  },

  simulateMetaWebhook: (payload: { senderPsid: string; text: string }) =>
    requestJson<SimulateWebhookData>('/api/messenger/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
