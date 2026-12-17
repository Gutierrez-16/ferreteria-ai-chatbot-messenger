import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { ILogger } from '../../../application/ports/outbound/logger.port.js';
import { AppError, ExternalServiceError } from '../../../domain/errors/domain-error.js';

/**
 * Middleware centralizado de manejo de errores para Express 5.
 * Mapea errores de dominio, validación Zod y JSON malformado sin exponer stack traces en producción.
 */
export function createErrorHandlerMiddleware(logger: ILogger, isProduction: boolean) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof AppError) {
      logger.warn(
        { code: err.code, statusCode: err.statusCode, path: req.originalUrl, details: err.details },
        err.message
      );
      const safeMessage =
        isProduction && err instanceof ExternalServiceError
          ? 'El servicio externo no respondió correctamente. Intenta nuevamente.'
          : err.message;
      res.status(err.statusCode).json({
        status: 'error',
        error: {
          code: err.code,
          message: safeMessage,
          ...(!isProduction && err.details !== undefined ? { details: err.details } : {}),
        },
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        status: 'error',
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Error de validación en los datos enviados.',
          details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
      return;
    }

    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      res.status(400).json({
        status: 'error',
        error: {
          code: 'INVALID_JSON',
          message: 'El cuerpo de la petición contiene JSON inválido.',
        },
      });
      return;
    }

    logger.error({ err, path: req.originalUrl, method: req.method }, 'Unhandled server error');
    res.status(500).json({
      status: 'error',
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: isProduction
          ? 'Ocurrió un error interno inesperado.'
          : err instanceof Error
            ? err.message
            : 'Error interno desconocido.',
      },
    });
  };
}
