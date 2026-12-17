import type { Request, Response } from 'express';
import { z } from 'zod';
import type { IOrderRepository } from '../../../application/ports/outbound/order-repository.port.js';
import type { IProductRepository } from '../../../application/ports/outbound/product-repository.port.js';
import type { IUserRepository } from '../../../application/ports/outbound/user-repository.port.js';
import { ValidationError } from '../../../domain/errors/domain-error.js';

export const CreateDirectOrderSchema = z.object({
  externalUserId: z.string().trim().min(1).max(120).default('api-direct-user'),
  channel: z.enum(['web', 'messenger', 'api']).default('api'),
  customerName: z.string().trim().min(2, { error: 'Nombre completo requerido' }).max(150),
  customerPhone: z.string().trim().min(7, { error: 'Número de celular inválido' }).max(40),
  customerAddress: z.string().trim().min(5, { error: 'Dirección requerida' }).max(255),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().positive().max(50),
      })
    )
    .min(1, { error: 'Debe incluir al menos un producto' })
    .max(20, { error: 'Máximo 20 productos distintos por pedido' }),
});

export const UpdateProductSchema = z.object({
  price: z.coerce.number().min(0, { error: 'Precio inválido' }).max(100000).optional(),
  stock: z.coerce.number().int().min(0, { error: 'Stock inválido' }).max(100000).optional(),
  description: z.string().trim().min(3).max(500).optional(),
});

export class CatalogController {
  constructor(
    private readonly productRepo: IProductRepository,
    private readonly orderRepo: IOrderRepository,
    private readonly userRepo: IUserRepository,
    private readonly resetDemoStockFn: () => Promise<void>,
    private readonly isProduction: boolean
  ) {}

  listProducts = async (req: Request, res: Response): Promise<void> => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const products = query
      ? await this.productRepo.searchByQuery(query)
      : await this.productRepo.findAllActive();

    res.status(200).json({
      status: 'ok',
      data: products.map((p) => p.toJSON()),
    });
  };

  updateProduct = async (req: Request, res: Response): Promise<void> => {
    const productId = Number(req.params.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      throw new ValidationError('ID de producto inválido.');
    }

    const body = req.body as z.infer<typeof UpdateProductSchema>;
    const updated = await this.productRepo.updateProduct(productId, body);

    res.status(200).json({
      status: 'ok',
      data: updated.toJSON(),
    });
  };

  listOrders = async (req: Request, res: Response): Promise<void> => {
    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
    const orders = await this.orderRepo.listAll(limit);

    res.status(200).json({
      status: 'ok',
      data: orders,
    });
  };

  createOrder = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof CreateDirectOrderSchema>;
    const user = await this.userRepo.upsert({
      externalId: body.externalUserId,
      channel: body.channel,
      fullName: body.customerName,
      phone: body.customerPhone,
      address: body.customerAddress,
    });

    const order = await this.orderRepo.createOrderAtomic({
      userId: user.id,
      customerName: body.customerName,
      customerPhone: body.customerPhone,
      customerAddress: body.customerAddress,
      notes: body.notes ?? null,
      items: body.items,
    });

    res.status(201).json({
      status: 'ok',
      data: order,
    });
  };

  resetDemoStock = async (_req: Request, res: Response): Promise<void> => {
    if (this.isProduction) {
      res.status(403).json({
        status: 'error',
        error: { code: 'FORBIDDEN', message: 'Operación deshabilitada en producción.' },
      });
      return;
    }

    await this.resetDemoStockFn();
    const products = await this.productRepo.findAllActive();
    res.status(200).json({
      status: 'ok',
      data: {
        message: 'Stock inicial del catálogo restaurado.',
        products: products.map((p) => p.toJSON()),
      },
    });
  };
}
