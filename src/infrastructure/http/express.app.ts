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

  // Seguridad HTTP (Helmet con CSP estricto sin inline scripts ni clickjacking)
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
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    next();
  });

  // CORS estricto: por defecto mismo origen; en producción nunca se permite wildcard '*'
  const rawCors = config.CORS_ORIGIN.trim();
  const allowedOrigins =
    rawCors === ''
      ? []
      : rawCors === '*' && config.NODE_ENV !== 'production'
        ? '*'
        : rawCors
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s.length > 0 && s !== '*');

  if (allowedOrigins === '*') {
    app.use(
      cors({
        origin: '*',
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      })
    );
  } else if (allowedOrigins.length > 0) {
    app.use(
      cors({
        origin: (origin, cb) => {
          if (!origin || allowedOrigins.includes(origin)) {
            cb(null, true);
          } else {
            cb(null, false);
          }
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      })
    );
  }

  // Rate limiting diferenciado ANTES del body parser para mitigar DoS y Denial of Wallet
  if (config.NODE_ENV !== 'test') {
    const rateLimitMessage = {
      status: 'error',
      error: {
        code: 'RATE_LIMITED',
        message: 'Demasiadas solicitudes. Intenta nuevamente en unos segundos.',
      },
    };

    app.use(
      '/api/chat/message',
      rateLimit({
        windowMs: config.RATE_LIMIT_WINDOW_MS,
        limit: Math.min(config.RATE_LIMIT_MAX_REQUESTS, 25),
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: rateLimitMessage,
      })
    );

    app.use(
      '/api/auth',
      rateLimit({
        windowMs: config.RATE_LIMIT_WINDOW_MS,
        limit: 15,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: rateLimitMessage,
      })
    );

    app.use(
      '/api/settings',
      rateLimit({
        windowMs: config.RATE_LIMIT_WINDOW_MS,
        limit: Math.min(config.RATE_LIMIT_MAX_REQUESTS, 20),
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: rateLimitMessage,
      })
    );

    app.use(
      '/api',
      rateLimit({
        windowMs: config.RATE_LIMIT_WINDOW_MS,
        limit: config.RATE_LIMIT_MAX_REQUESTS,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: rateLimitMessage,
      })
    );

    app.use(
      '/webhook',
      rateLimit({
        windowMs: config.RATE_LIMIT_WINDOW_MS,
        limit: Math.max(config.RATE_LIMIT_MAX_REQUESTS, 240),
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: rateLimitMessage,
      })
    );
  }

  // Captura obligatoria del rawBody para validar X-Hub-Signature-256 de Meta Messenger
  app.use(
    express.json({
      limit: '128kb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  app.use(createRequestLoggerMiddleware(logger));

  // Rutas oficiales de Meta Webhook (URL dinámica /webhook/messenger/:webhookId generada al habilitar)
  app.get('/webhook/messenger/:webhookId', controllers.messenger.verifyWebhook);
  app.post('/webhook/messenger/:webhookId', controllers.messenger.receiveWebhook);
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

  // Interfaz Web estática (compilada desde web/ con HeroUI v3; bloquea dotfiles explícitamente)
  const publicDir = path.resolve(process.cwd(), 'public');
  app.use(
    express.static(publicDir, {
      dotfiles: 'deny',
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
