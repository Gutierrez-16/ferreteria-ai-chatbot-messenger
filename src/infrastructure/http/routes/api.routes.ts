import { Router } from 'express';
import {
  CatalogController,
  CreateDirectOrderSchema,
  UpdateProductSchema,
} from '../controllers/catalog.controller.js';
import {
  ChatController,
  ResetConversationSchema,
  SendMessageSchema,
} from '../controllers/chat.controller.js';
import { HealthController } from '../controllers/health.controller.js';
import {
  CreateFaqSchema,
  KnowledgeController,
  SemanticSearchSchema,
} from '../controllers/knowledge.controller.js';
import {
  MessengerController,
  SimulateMessengerSchema,
} from '../controllers/messenger.controller.js';
import {
  SettingsController,
  TestOpenAISchema,
  UpdateSettingsSchema,
} from '../controllers/settings.controller.js';
import { getAdminAuthStatus, requireAdminAuth } from '../middlewares/admin-auth.middleware.js';
import { validateBody } from '../middlewares/validate.middleware.js';

export interface RouteControllers {
  readonly health: HealthController;
  readonly chat: ChatController;
  readonly catalog: CatalogController;
  readonly knowledge: KnowledgeController;
  readonly messenger: MessengerController;
  readonly settings: SettingsController;
}

export function createApiRouter(controllers: RouteControllers): Router {
  const router = Router();

  // Salud & Estado de acceso administrativo
  router.get('/health', controllers.health.getHealth);
  router.get('/admin/auth-status', getAdminAuthStatus);

  // Configuración en caliente (OpenAI + Meta Messenger) — PROTEGIDO POR ADMIN AUTH
  router.get('/settings', requireAdminAuth, controllers.settings.getSettings);
  router.put(
    '/settings',
    requireAdminAuth,
    validateBody(UpdateSettingsSchema),
    controllers.settings.updateSettings
  );
  router.post(
    '/settings/test-openai',
    requireAdminAuth,
    validateBody(TestOpenAISchema),
    controllers.settings.testOpenAIConnection
  );

  // Etapa 1: API Conversacional Chatbot con AI
  router.post('/chat/message', validateBody(SendMessageSchema), controllers.chat.sendMessage);
  router.post('/chat/reset', validateBody(ResetConversationSchema), controllers.chat.resetConversation);
  router.get('/chat/conversations', requireAdminAuth, controllers.chat.listConversations);
  router.get(
    '/chat/conversations/:id/messages',
    requireAdminAuth,
    controllers.chat.getConversationMessages
  );

  // Catálogo & Pedidos (MySQL)
  router.get('/products', controllers.catalog.listProducts);
  router.patch(
    '/products/:id',
    requireAdminAuth,
    validateBody(UpdateProductSchema),
    controllers.catalog.updateProduct
  );
  router.get('/orders', requireAdminAuth, controllers.catalog.listOrders);
  router.post(
    '/orders',
    requireAdminAuth,
    validateBody(CreateDirectOrderSchema),
    controllers.catalog.createOrder
  );
  router.post('/admin/reset-demo-stock', requireAdminAuth, controllers.catalog.resetDemoStock);

  // Base de Datos Vectorial & FAQs (RAG)
  router.get('/faqs', controllers.knowledge.listFaqsAndStats);
  router.post(
    '/faqs',
    requireAdminAuth,
    validateBody(CreateFaqSchema),
    controllers.knowledge.createFaq
  );
  router.delete('/faqs/:id', requireAdminAuth, controllers.knowledge.deleteFaq);
  router.post('/faqs/search', validateBody(SemanticSearchSchema), controllers.knowledge.searchSemantic);
  router.post('/faqs/reindex', requireAdminAuth, controllers.knowledge.reindex);

  // Etapa 2: Simulador local Meta Messenger (protegido y bloqueado en producción)
  router.post(
    '/messenger/simulate',
    requireAdminAuth,
    validateBody(SimulateMessengerSchema),
    controllers.messenger.simulateWebhook
  );

  return router;
}
