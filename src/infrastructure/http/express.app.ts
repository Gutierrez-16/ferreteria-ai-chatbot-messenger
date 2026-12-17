import cors from 'cors';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import path from 'node:path';
import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import type { AppConfig } from '../config/env.config.js';
import { createErrorHandlerMiddleware } from './middlewares/error-handler.middleware.js';
import { createRequestLoggerMiddleware } from './middlewares/request-logger.middleware.js';
import { createApiRouter, type RouteControllers } from './routes/api.routes.js';

export function createExpressApp(
  config: AppConfig,
  logger: ILogger,
  controllers: RouteControllers
): Express {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  // Seguridad HTTP (Helmet con CSP estricto sin inline scripts)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    cors({
      origin: config.CORS_ORIGIN === '*' ? '*' : config.CORS_ORIGIN.split(',').map((s) => s.trim()),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    })
  );

  // Captura obligatoria del rawBody para validar X-Hub-Signature-256 de Meta Messenger
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  app.use(createRequestLoggerMiddleware(logger));

  // Rate limiting sobre rutas /api y /webhook (excluido en entorno de tests)
  if (config.NODE_ENV !== 'test') {
    const limiter = rateLimit({
      windowMs: config.RATE_LIMIT_WINDOW_MS,
      limit: config.RATE_LIMIT_MAX_REQUESTS,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: {
        status: 'error',
        error: {
          code: 'RATE_LIMITED',
          message: 'Demasiadas solicitudes. Intenta nuevamente en unos segundos.',
        },
      },
    });
    app.use('/api', limiter);
    app.use('/webhook', limiter);
  }

  // Rutas oficiales de Meta Webhook (/webhook/messenger)
  app.get('/webhook/messenger', controllers.messenger.verifyWebhook);
  app.post('/webhook/messenger', controllers.messenger.receiveWebhook);

  // API REST
  app.use('/api', createApiRouter(controllers));

  // 404 JSON para rutas /api desconocidas (sintaxis Express 5)
  app.all('/api/{*splat}', (_req, res) => {
    res.status(404).json({
      status: 'error',
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'Endpoint API no encontrado.',
      },
    });
  });

  // Interfaz Web estática (compilada desde web/ con HeroUI v3)
  const publicDir = path.resolve(process.cwd(), 'public');
  app.use(
    express.static(publicDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  app.get('/{*splat}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // Middleware global de errores (Express 5 atrapa errores async automáticamente)
  app.use(createErrorHandlerMiddleware(logger, config.NODE_ENV === 'production'));

  return app;
}
