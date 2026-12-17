import pino, { type Logger as PinoLogger } from 'pino';
import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import { ConfigSingleton } from '../config/env.config.js';

/**
 * Singleton Pattern: instancia centralizada de logging estructurado (Pino) que implementa ILogger.
 */
export class LoggerSingleton implements ILogger {
  private static instance: LoggerSingleton | null = null;
  private readonly pinoLogger: PinoLogger;

  private constructor() {
    const config = ConfigSingleton.getInstance();
    const isPretty = config.NODE_ENV === 'development';

    this.pinoLogger = pino({
      level: config.NODE_ENV === 'test' ? 'silent' : config.LOG_LEVEL,
      ...(isPretty
        ? {
            transport: {
              target: 'pino-pretty',
              options: {
                colorize: true,
                translateTime: 'SYS:HH:MM:ss',
                ignore: 'pid,hostname',
              },
            },
          }
        : {}),
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers["x-admin-key"]',
          'req.headers["x-goog-api-key"]',
          'err.headers.authorization',
          'err.headers["x-goog-api-key"]',
          'err.config.headers.authorization',
          'err.config.headers["x-goog-api-key"]',
          '*.authorization',
          '*.apiKey',
          '*.openAIApiKey',
          '*.metaAppSecret',
          '*.metaPageAccessToken',
          '*.metaVerifyToken',
          '*.password',
          '*.secret',
          '*.token',
          '*.OPENAI_API_KEY',
          '*.META_APP_SECRET',
          '*.META_PAGE_ACCESS_TOKEN',
          '*.META_VERIFY_TOKEN',
          '*.DB_PASSWORD',
          '*.ADMIN_ACCESS_KEY',
        ],
        censor: '[REDACTED]',
      },
    });
  }

  static getInstance(): LoggerSingleton {
    if (!LoggerSingleton.instance) {
      LoggerSingleton.instance = new LoggerSingleton();
    }
    return LoggerSingleton.instance;
  }

  info(objOrMsg: Record<string, unknown> | string, msg?: string): void {
    if (typeof objOrMsg === 'string') {
      this.pinoLogger.info(objOrMsg);
    } else {
      this.pinoLogger.info(objOrMsg, msg);
    }
  }

  warn(objOrMsg: Record<string, unknown> | string, msg?: string): void {
    if (typeof objOrMsg === 'string') {
      this.pinoLogger.warn(objOrMsg);
    } else {
      this.pinoLogger.warn(objOrMsg, msg);
    }
  }

  error(objOrMsg: Record<string, unknown> | string, msg?: string): void {
    if (typeof objOrMsg === 'string') {
      this.pinoLogger.error(objOrMsg);
    } else {
      this.pinoLogger.error(objOrMsg, msg);
    }
  }

  debug(objOrMsg: Record<string, unknown> | string, msg?: string): void {
    if (typeof objOrMsg === 'string') {
      this.pinoLogger.debug(objOrMsg);
    } else {
      this.pinoLogger.debug(objOrMsg, msg);
    }
  }
}
