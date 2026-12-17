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

  // Salud & Arquitectura
  router.get('/health', controllers.health.getHealth);

  // Configuración en caliente (OpenAI + Meta Messenger)
  router.get('/settings', controllers.settings.getSettings);
  router.put('/settings', validateBody(UpdateSettingsSchema), controllers.settings.updateSettings);
  router.post(
    '/settings/test-openai',
    validateBody(TestOpenAISchema),
    controllers.settings.testOpenAIConnection
  );

  // Etapa 1: API Conversacional Chatbot con AI
  router.post('/chat/message', validateBody(SendMessageSchema), controllers.chat.sendMessage);
  router.post('/chat/reset', validateBody(ResetConversationSchema), controllers.chat.resetConversation);
  router.get('/chat/conversations', controllers.chat.listConversations);
  router.get('/chat/conversations/:id/messages', controllers.chat.getConversationMessages);

  // Catálogo & Pedidos (MySQL)
  router.get('/products', controllers.catalog.listProducts);
  router.patch('/products/:id', validateBody(UpdateProductSchema), controllers.catalog.updateProduct);
  router.get('/orders', controllers.catalog.listOrders);
  router.post('/orders', validateBody(CreateDirectOrderSchema), controllers.catalog.createOrder);
  router.post('/admin/reset-demo-stock', controllers.catalog.resetDemoStock);

  // Base de Datos Vectorial & FAQs (RAG)
  router.get('/faqs', controllers.knowledge.listFaqsAndStats);
  router.post('/faqs', validateBody(CreateFaqSchema), controllers.knowledge.createFaq);
  router.delete('/faqs/:id', controllers.knowledge.deleteFaq);
  router.post('/faqs/search', validateBody(SemanticSearchSchema), controllers.knowledge.searchSemantic);
  router.post('/faqs/reindex', controllers.knowledge.reindex);

  // Etapa 2: Simulador local Meta Messenger (bloqueado en producción)
  router.post(
    '/messenger/simulate',
    validateBody(SimulateMessengerSchema),
    controllers.messenger.simulateWebhook
  );

  return router;
}
