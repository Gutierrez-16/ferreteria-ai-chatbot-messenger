import type { NextFunction, Request, Response } from 'express';
import type { ILogger } from '../../../application/ports/outbound/logger.port.js';

export function createRequestLoggerMiddleware(logger: ILogger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api') || req.path.startsWith('/webhook')) {
        logger.info(
          {
            method: req.method,
            path: req.path,
            statusCode: res.statusCode,
            durationMs: Date.now() - start,
          },
          'HTTP request completed'
        );
      }
    });
    next();
  };
}
