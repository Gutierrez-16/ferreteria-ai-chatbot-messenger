import type { Request, Response } from 'express';
import type { IAdminAuthService } from '../../../application/ports/outbound/admin-auth.port.js';
import type { IEmbeddingProvider } from '../../../application/ports/outbound/embedding-provider.port.js';
import type { ILLMProvider } from '../../../application/ports/outbound/llm-provider.port.js';
import type { IVectorStore } from '../../../application/ports/outbound/vector-store.port.js';
import { ConfigSingleton } from '../../config/env.config.js';
import { isAdminRequest } from '../middlewares/admin-auth.middleware.js';

export class HealthController {
  private readonly startedAt = new Date();

  constructor(
    private readonly pingDatabase: () => Promise<boolean>,
    private readonly llmProvider: ILLMProvider,
    private readonly embeddingProvider: IEmbeddingProvider,
    private readonly vectorStore: IVectorStore,
    private readonly authService?: IAdminAuthService
  ) {}

  getHealth = async (req: Request, res: Response): Promise<void> => {
    const config = ConfigSingleton.getInstance();
    const isProd = config.NODE_ENV === 'production';
    const canSeeDetails = !isProd || (await isAdminRequest(req, this.authService));

    const [mysqlConnected, vectorStats] = await Promise.all([
      this.pingDatabase(),
      this.vectorStore.getStats(),
    ]);

    const healthy = mysqlConnected && vectorStats.ready;

    if (!canSeeDetails) {
      res.status(healthy ? 200 : 503).json({
        status: healthy ? 'ok' : 'degraded',
        data: {
          service: config.APP_NAME,
          uptimeSeconds: Math.round(process.uptime()),
          mysql: { connected: mysqlConnected },
          vectorDatabase: { ready: vectorStats.ready },
        },
      });
      return;
    }

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      data: {
        service: config.APP_NAME,
        environment: config.NODE_ENV,
        port: config.PORT,
        uptimeSeconds: Math.round(process.uptime()),
        startedAt: this.startedAt.toISOString(),
        mysql: {
          connected: mysqlConnected,
          ...(isProd ? {} : { database: config.DB_NAME, host: config.DB_HOST }),
        },
        vectorDatabase: {
          driver: vectorStats.driver,
          documentCount: vectorStats.documentCount,
          dimensions: vectorStats.dimensions,
          ready: vectorStats.ready,
          ...(isProd ? {} : { dataDir: vectorStats.dataDir }),
        },
        ai: {
          llmProvider: this.llmProvider.providerName,
          llmModel: this.llmProvider.modelName,
          usingLiveOpenAI: this.llmProvider.isRealAI,
          embeddingProvider: this.embeddingProvider.providerName,
          embeddingModel: this.embeddingProvider.modelName,
          embeddingDimensions: this.embeddingProvider.dimensions,
        },
        metaMessenger: {
          graphApiVersion: config.META_GRAPH_API_VERSION,
          webhookPath:
            config.META_WEBHOOK_ENABLED && config.META_WEBHOOK_ID
              ? `/webhook/messenger/${config.META_WEBHOOK_ID}`
              : 'Inactivo (se genera al habilitar)',
          signatureVerificationEnforced: config.META_ENFORCE_SIGNATURE,
          verifyTokenConfigured: Boolean(config.META_VERIFY_TOKEN),
          appSecretConfigured: Boolean(config.META_APP_SECRET),
          pageAccessTokenConfigured: Boolean(config.META_PAGE_ACCESS_TOKEN),
        },
        architecture: {
          style: 'Hexagonal (Ports & Adapters)',
          patterns: ['Singleton', 'Factory', 'Strategy', 'Proxy', 'Repository', 'Tool Registry', 'DI'],
        },
      },
    });
  };
}
