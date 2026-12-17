export type NavSection = 'chat' | 'products' | 'orders' | 'vector' | 'settings';

export interface AdminAuthStatus {
  hasAdmin: boolean;
  authenticated: boolean;
  registered?: boolean;
  username: string | null;
  accessToken?: string;
  tokenType?: 'Bearer';
  expiresAt?: string;
}

export interface ApiEnvelope<T> {
  status: 'ok' | 'degraded' | 'error';
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface HealthData {
  service: string;
  environment?: string;
  port?: number;
  uptimeSeconds: number;
  startedAt?: string;
  mysql: {
    connected: boolean;
    database?: string;
    host?: string;
  };
  vectorDatabase: {
    driver?: string;
    documentCount?: number;
    dimensions?: number;
    ready: boolean;
    dataDir?: string;
  };
  ai?: {
    llmProvider: string;
    llmModel: string;
    usingLiveOpenAI: boolean;
    embeddingProvider: string;
    embeddingModel: string;
    embeddingDimensions: number;
  };
  metaMessenger?: {
    graphApiVersion: string;
    webhookPath: string;
    signatureVerificationEnforced: boolean;
    verifyTokenConfigured: boolean;
    appSecretConfigured: boolean;
    pageAccessTokenConfigured: boolean;
  };
  architecture?: {
    style: string;
    patterns: string[];
  };
}

export interface ProductItem {
  id: number;
  sku: string;
  name: string;
  description: string;
  category: string;
  unit: string;
  price: number;
  formattedPrice: string;
  stock: number;
  isActive: boolean;
}

export interface OrderLineItem {
  id: number;
  productId: number;
  productName: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
}

export interface OrderRecord {
  id: number;
  orderCode: string;
  userId: number;
  conversationId: number | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  status: 'pending' | 'confirmed' | 'processing' | 'delivered' | 'cancelled';
  totalAmount: number;
  notes: string | null;
  createdAt: string;
  items: OrderLineItem[];
}

export interface FaqItem {
  id: number;
  faqCode: string;
  category: 'productos' | 'servicios' | 'horarios';
  question: string;
  answer: string;
  vectorSyncedAt: string | null;
}

export interface VectorStats {
  driver: string;
  documentCount: number;
  dimensions: number;
  ready: boolean;
  dataDir?: string;
  embeddingProvider: string;
  embeddingModel: string;
}

export interface FaqsAndStatsResponse {
  faqs: FaqItem[];
  vectorStats: VectorStats;
}

export interface SemanticSearchMatch {
  id: string;
  faqCode: string;
  category: string;
  question: string;
  answer: string;
  score: number;
}

export interface SemanticSearchResponse {
  query: string;
  vectorDriver: string;
  embeddingProvider: string;
  matches: SemanticSearchMatch[];
}

export interface ToolTrace {
  toolName: string;
  args: Record<string, unknown>;
  resultSummary: string;
  durationMs: number;
}

export interface ChatResponseData {
  conversationId: number;
  userId: number;
  reply: string;
  isFirstInteraction: boolean;
  provider: string;
  model: string;
  tokensUsed: number;
  latencyMs: number;
  toolTraces: ToolTrace[];
  deduplicated: boolean;
}

export interface ConversationSummary {
  conversation: {
    id: number;
    userId: number;
    channel: 'web' | 'messenger' | 'api';
    status: string;
    isFirstInteraction: boolean;
    lastMessageAt: string;
  };
  userExternalId: string;
  userName: string | null;
  messageCount: number;
  lastMessagePreview: string | null;
}

export interface StoredMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  toolName: string | null;
  toolPayload: { toolTraces?: ToolTrace[] } | null;
  tokensUsed: number;
  latencyMs: number;
  createdAt: string;
}

export interface SettingsData {
  appName: string;
  port: number;
  environment: string;
  aiProvider: 'auto' | 'openai' | 'google' | 'groq' | 'openrouter' | 'custom' | 'fallback';
  detectedProviderName: string;
  detectedProviderKind: string;
  aiBaseUrl: string;
  aiChatModel: string;
  hasOpenAIKey: boolean;
  openAIKeyPreview: string;
  openAIChatModel: string;
  openAIEmbeddingModel: string;
  openAITemperature: number;
  activeLLMProvider: string;
  activeLLMModel: string;
  usingLiveOpenAI: boolean;
  activeEmbeddingProvider: string;
  activeEmbeddingModel: string;
  activeEmbeddingDimensions: number;
  metaGraphApiVersion: string;
  metaVerifyToken: string;
  metaVerifyTokenPreview?: string;
  hasMetaVerifyToken: boolean;
  hasMetaAppSecret: boolean;
  metaAppSecretPreview: string;
  hasMetaPageAccessToken: boolean;
  metaPageAccessTokenPreview: string;
  metaEnforceSignature: boolean;
  metaWebhookEnabled: boolean;
  metaWebhookId?: string;
  webhookUrl: string;
}

export interface UpdateSettingsPayload {
  appName?: string;
  aiProvider?: 'auto' | 'openai' | 'google' | 'groq' | 'openrouter' | 'custom' | 'fallback';
  openAIApiKey?: string;
  clearOpenAIApiKey?: boolean;
  aiBaseUrl?: string;
  aiChatModel?: string;
  openAIChatModel?: string;
  openAIEmbeddingModel?: string;
  openAITemperature?: number;
  metaGraphApiVersion?: string;
  metaVerifyToken?: string;
  metaAppSecret?: string;
  clearMetaAppSecret?: boolean;
  metaPageAccessToken?: string;
  clearMetaPageAccessToken?: boolean;
  metaEnforceSignature?: boolean;
  metaWebhookEnabled?: boolean;
  regenerateWebhookId?: boolean;
}

export interface SimulateWebhookData {
  simulatedHeaders: Record<string, string>;
  signatureVerified: boolean;
  webhookPayload: unknown;
  outcomes: Array<{
    senderPsid: string;
    messageId: string;
    reply: string;
    deduplicated: boolean;
    toolTraces: ToolTrace[];
  }>;
}
