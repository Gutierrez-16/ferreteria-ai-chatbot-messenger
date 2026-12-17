import type { NextFunction, Request, Response } from 'express';
import { type ZodType } from 'zod';
import { ValidationError } from '../../../domain/errors/domain-error.js';

/**
 * Middleware genérico reutilizable (DRY) para validar req.body con Zod v4.
 */
export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'body',
        message: issue.message,
      }));
      next(new ValidationError('Datos de entrada inválidos.', details));
      return;
    }

    req.body = parsed.data;
    next();
  };
}
