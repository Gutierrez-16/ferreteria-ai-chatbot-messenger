import { Router } from 'express';
import type { IAdminAuthService } from '../../../application/ports/outbound/admin-auth.port.js';
import { AuthController, AuthCredentialsSchema } from '../controllers/auth.controller.js';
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
import { createRequireAdminAuth } from '../middlewares/admin-auth.middleware.js';
import { validateBody } from '../middlewares/validate.middleware.js';

export interface RouteControllers {
  readonly auth: AuthController;
  readonly authService: IAdminAuthService;
  readonly health: HealthController;
  readonly chat: ChatController;
  readonly catalog: CatalogController;
  readonly knowledge: KnowledgeController;
  readonly messenger: MessengerController;
  readonly settings: SettingsController;
}

export function createApiRouter(controllers: RouteControllers): Router {
  const router = Router();
  const requireAdminAuth = createRequireAdminAuth(controllers.authService);

  // Salud & Autenticación de administrador (registro inicial único + login con cookie HttpOnly)
  router.get('/health', controllers.health.getHealth);
  router.get('/auth/status', controllers.auth.getStatus);
  router.post('/auth/register', validateBody(AuthCredentialsSchema), controllers.auth.register);
  router.post('/auth/login', validateBody(AuthCredentialsSchema), controllers.auth.login);
  router.post('/auth/logout', controllers.auth.logout);

  // Configuración en caliente (OpenAI + Meta Messenger) — PROTEGIDO POR SESIÓN ADMIN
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

  // Etapa 1: API Conversacional Chatbot con AI — PROTEGIDO POR JWT FIRMADO
  router.post(
    '/chat/message',
    requireAdminAuth,
    validateBody(SendMessageSchema),
    controllers.chat.sendMessage
  );
  router.post(
    '/chat/reset',
    requireAdminAuth,
    validateBody(ResetConversationSchema),
    controllers.chat.resetConversation
  );
  router.get('/chat/conversations', requireAdminAuth, controllers.chat.listConversations);
  router.get(
    '/chat/conversations/:id/messages',
    requireAdminAuth,
    controllers.chat.getConversationMessages
  );

  // Catálogo & Pedidos (MySQL)
  router.get('/products', requireAdminAuth, controllers.catalog.listProducts);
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
  router.get('/faqs', requireAdminAuth, controllers.knowledge.listFaqsAndStats);
  router.post(
    '/faqs',
    requireAdminAuth,
    validateBody(CreateFaqSchema),
    controllers.knowledge.createFaq
  );
  router.delete('/faqs/:id', requireAdminAuth, controllers.knowledge.deleteFaq);
  router.post(
    '/faqs/search',
    requireAdminAuth,
    validateBody(SemanticSearchSchema),
    controllers.knowledge.searchSemantic
  );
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
