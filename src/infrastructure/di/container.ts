import type { Express } from 'express';
import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import { CheckAvailabilityTool } from '../../application/tools/check-availability.tool.js';
import { GetCustomerOrdersTool } from '../../application/tools/get-customer-orders.tool.js';
import { ListCatalogTool } from '../../application/tools/list-catalog.tool.js';
import { RegisterOrderTool } from '../../application/tools/register-order.tool.js';
import { SearchFaqsTool } from '../../application/tools/search-faqs.tool.js';
import { ToolRegistry } from '../../application/tools/tool-registry.js';
import { HandleMessengerWebhookUseCase } from '../../application/use-cases/handle-messenger-webhook.use-case.js';
import { IndexKnowledgeBaseUseCase } from '../../application/use-cases/index-knowledge-base.use-case.js';
import { ProcessIncomingMessageUseCase } from '../../application/use-cases/process-incoming-message.use-case.js';
import { SearchKnowledgeBaseUseCase } from '../../application/use-cases/search-knowledge-base.use-case.js';
import { EmbeddingProviderFactory } from '../ai/embedding-provider.factory.js';
import { LLMProviderFactory } from '../ai/llm-provider.factory.js';
import { LocalSemanticEmbeddingProvider } from '../ai/local-semantic-embedding.provider.js';
import {
  RuntimeEmbeddingProviderProxy,
  RuntimeLLMProviderProxy,
} from '../ai/runtime-provider.proxies.js';
import { MySQLAdminAuthService } from '../auth/mysql-admin-auth.service.js';
import { InMemoryTTLCache } from '../cache/in-memory-ttl.cache.js';
import { ConfigSingleton, type AppConfig } from '../config/env.config.js';
import { runMigrations } from '../database/mysql/migrate.js';
import { MySQLPoolSingleton } from '../database/mysql/mysql-connection.singleton.js';
import { MySQLConversationRepository } from '../database/mysql/repositories/mysql-conversation.repository.js';
import { MySQLFaqRepository } from '../database/mysql/repositories/mysql-faq.repository.js';
import { MySQLOrderRepository } from '../database/mysql/repositories/mysql-order.repository.js';
import { MySQLProductRepository } from '../database/mysql/repositories/mysql-product.repository.js';
import { MySQLUserRepository } from '../database/mysql/repositories/mysql-user.repository.js';
import { runSeed } from '../database/mysql/seed.js';
import { AuthController } from '../http/controllers/auth.controller.js';
import { CatalogController } from '../http/controllers/catalog.controller.js';
import { ChatController } from '../http/controllers/chat.controller.js';
import { HealthController } from '../http/controllers/health.controller.js';
import { KnowledgeController } from '../http/controllers/knowledge.controller.js';
import { MessengerController } from '../http/controllers/messenger.controller.js';
import { SettingsController } from '../http/controllers/settings.controller.js';
import { createExpressApp } from '../http/express.app.js';
import { LoggerSingleton } from '../logging/pino.logger.js';
import { MetaMessengerAdapter } from '../messenger/meta-messenger.adapter.js';
import { VectorStoreFactory } from '../vector/vector-store.factory.js';

export interface AppContainer {
  readonly config: AppConfig;
  readonly logger: ILogger;
  readonly app: Express;
  readonly shutdown: () => Promise<void>;
}

/**
 * Composition Root (Dependency Injection Container):
 * Ensambla todas las piezas de la Arquitectura Hexagonal sin acoplar el dominio ni la aplicación.
 */
export async function buildApplicationContainer(
  options: { autoBootstrapData?: boolean } = { autoBootstrapData: true }
): Promise<AppContainer> {
  const config = ConfigSingleton.getInstance();
  const logger: ILogger = LoggerSingleton.getInstance();

  if (options.autoBootstrapData) {
    await runMigrations();
    await runSeed();
  }

  const pool = MySQLPoolSingleton.getPool();

  // 1. Outbound Adapters — Repositorios MySQL (Repository Pattern)
  const productRepo = new MySQLProductRepository(pool);
  const userRepo = new MySQLUserRepository(pool);
  const conversationRepo = new MySQLConversationRepository(pool);
  const orderRepo = new MySQLOrderRepository(pool);
  const faqRepo = new MySQLFaqRepository(pool);

  // 2. Outbound Adapters — IA & Base de Datos Vectorial (Factory + Strategy + Proxy Patterns)
  const embeddingProxy = new RuntimeEmbeddingProviderProxy(
    EmbeddingProviderFactory.create(config, logger)
  );
  const vectorStore = await VectorStoreFactory.create(config, logger);
  const llmProxy = new RuntimeLLMProviderProxy(LLMProviderFactory.create(config, logger));

  // 3. Use Cases de Conocimiento Vectorial (RAG)
  const indexKnowledgeBaseUseCase = new IndexKnowledgeBaseUseCase(
    faqRepo,
    embeddingProxy,
    vectorStore,
    logger
  );
  const searchKnowledgeBaseUseCase = new SearchKnowledgeBaseUseCase(
    embeddingProxy,
    vectorStore,
    config.VECTOR_MIN_SIMILARITY
  );

  // Sincronización automática de la DB vectorial si está vacía o cambió la dimensión de embeddings
  if (options.autoBootstrapData) {
    const stats = await vectorStore.getStats();
    if (!stats.ready || stats.dimensions !== embeddingProxy.dimensions) {
      try {
        await indexKnowledgeBaseUseCase.execute();
      } catch (err) {
        logger.warn(
          { err, failedProvider: embeddingProxy.providerName },
          'Embeddings externos no disponibles al iniciar (cuota/auth); activando LocalSemanticEmbeddingProvider (384d)'
        );
        embeddingProxy.swap(new LocalSemanticEmbeddingProvider());
        const afterStats = await vectorStore.getStats();
        if (!afterStats.ready || afterStats.dimensions !== embeddingProxy.dimensions) {
          await indexKnowledgeBaseUseCase.execute();
        }
      }
    }
  }

  // 4. Herramientas Autónomas del Agente AI (Tool Registry / Strategy Pattern)
  const toolRegistry = new ToolRegistry([
    new SearchFaqsTool(searchKnowledgeBaseUseCase, config.VECTOR_TOP_K),
    new ListCatalogTool(productRepo),
    new CheckAvailabilityTool(productRepo),
    new RegisterOrderTool(orderRepo, userRepo),
    new GetCustomerOrdersTool(orderRepo),
  ]);

  const securityCache = new InMemoryTTLCache(3000);

  // 5. Core Use Case Conversacional
  const processMessageUseCase = new ProcessIncomingMessageUseCase(
    userRepo,
    conversationRepo,
    llmProxy,
    toolRegistry,
    logger,
    {
      appName: config.APP_NAME,
      historyLimit: config.CONVERSATION_HISTORY_LIMIT,
      maxToolIterations: config.OPENAI_MAX_TOOL_ITERATIONS,
    },
    securityCache
  );

  // 6. Canal Meta Messenger (Etapa 2) con lectura dinámica de credenciales
  const messengerChannel = new MetaMessengerAdapter(
    () => {
      const current = ConfigSingleton.getInstance();
      return {
        graphApiVersion: current.META_GRAPH_API_VERSION,
        pageAccessToken: current.META_PAGE_ACCESS_TOKEN,
      };
    },
    logger
  );
  const handleMessengerWebhookUseCase = new HandleMessengerWebhookUseCase(
    processMessageUseCase,
    messengerChannel,
    logger
  );

  // 7. Driving Adapters — Controladores HTTP Express 5
  const adminAuthService = new MySQLAdminAuthService(pool);
  const controllers = {
    auth: new AuthController(adminAuthService),
    authService: adminAuthService,
    health: new HealthController(
      () => MySQLPoolSingleton.ping(),
      llmProxy,
      embeddingProxy,
      vectorStore,
      adminAuthService
    ),
    chat: new ChatController(processMessageUseCase, conversationRepo, userRepo, adminAuthService),
    catalog: new CatalogController(
      productRepo,
      orderRepo,
      userRepo,
      () => runSeed({ resetStock: true }),
      config.NODE_ENV === 'production'
    ),
    knowledge: new KnowledgeController(
      faqRepo,
      vectorStore,
      embeddingProxy,
      searchKnowledgeBaseUseCase,
      indexKnowledgeBaseUseCase
    ),
    messenger: new MessengerController(handleMessengerWebhookUseCase, logger, adminAuthService),
    settings: new SettingsController(llmProxy, embeddingProxy, indexKnowledgeBaseUseCase, logger),
  };

  const app = createExpressApp(config, logger, controllers);

  return {
    config,
    logger,
    app,
    shutdown: async () => {
      await MySQLPoolSingleton.close();
    },
  };
}
