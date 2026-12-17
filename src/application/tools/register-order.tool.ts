import { AppError } from '../../domain/errors/domain-error.js';
import { Money } from '../../domain/value-objects/money.vo.js';
import type { IOrderRepository } from '../ports/outbound/order-repository.port.js';
import type { IUserRepository } from '../ports/outbound/user-repository.port.js';
import type { IChatbotTool, ToolExecutionContext, ToolExecutionResult } from './tool.interface.js';

export class RegisterOrderTool implements IChatbotTool {
  readonly definition = {
    name: 'register_customer_order',
    description:
      'Registra un pedido confirmado en MySQL de forma transaccional (descontando stock real y actualizando datos del cliente). Llamar SOLO cuando se tengan nombre completo, número de celular, dirección de entrega y lista final de productos con product_id y quantity.',
    parameters: {
      type: 'object',
      properties: {
        customer_name: {
          type: 'string',
          description: 'Nombre completo del cliente.',
        },
        customer_phone: {
          type: 'string',
          description: 'Número de celular o teléfono del cliente (mínimo 7 dígitos).',
        },
        customer_address: {
          type: 'string',
          description: 'Dirección de entrega completa del pedido.',
        },
        notes: {
          type: 'string',
          description: 'Notas opcionales del pedido (referencia o método de pago preferido).',
        },
        items: {
          type: 'array',
          minItems: 1,
          description: 'Lista final confirmada de productos con su product_id numérico y cantidad.',
          items: {
            type: 'object',
            properties: {
              product_id: {
                type: 'integer',
                minimum: 1,
                description: 'ID numérico del producto en MySQL.',
              },
              quantity: {
                type: 'integer',
                minimum: 1,
                description: 'Cantidad confirmada del producto.',
              },
            },
            required: ['product_id', 'quantity'],
            additionalProperties: false,
          },
        },
      },
      required: ['customer_name', 'customer_phone', 'customer_address', 'items'],
      additionalProperties: false,
    },
  };

  constructor(
    private readonly orderRepo: IOrderRepository,
    private readonly userRepo: IUserRepository
  ) {}

  async execute(
    args: Record<string, unknown>,
    context: ToolExecutionContext
  ): Promise<ToolExecutionResult> {
    const customerName = typeof args.customer_name === 'string' ? args.customer_name.trim() : '';
    const customerPhone = typeof args.customer_phone === 'string' ? args.customer_phone.trim() : '';
    const customerAddress =
      typeof args.customer_address === 'string' ? args.customer_address.trim() : '';
    const notes = typeof args.notes === 'string' ? args.notes.trim() : null;

    const MAX_ITEMS_PER_ORDER = 20;
    const MAX_QTY_PER_ITEM = 50;
    const rawItems = Array.isArray(args.items) ? args.items.slice(0, MAX_ITEMS_PER_ORDER) : [];
    const mergedQuantities = new Map<number, number>();
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const productId = Number(rec.product_id);
      const quantity = Number(rec.quantity);
      if (Number.isInteger(productId) && productId > 0 && Number.isInteger(quantity) && quantity > 0) {
        const nextQty = Math.min((mergedQuantities.get(productId) ?? 0) + quantity, MAX_QTY_PER_ITEM);
        mergedQuantities.set(productId, nextQty);
      }
    }

    const digitsOnly = customerPhone.replace(/\D/g, '');
    const missingFields: string[] = [];
    if (customerName.length < 2) missingFields.push('nombre completo');
    if (digitsOnly.length < 7 || digitsOnly.length > 15) missingFields.push('número de celular válido');
    if (customerAddress.length < 5) missingFields.push('dirección de entrega');
    if (mergedQuantities.size === 0) missingFields.push('lista final de productos');

    if (missingFields.length > 0) {
      return {
        output: {
          success: false,
          error: `Faltan datos válidos para registrar el pedido: ${missingFields.join(', ')}.`,
          missingFields,
        },
        summary: `Validación fallida: faltan ${missingFields.join(', ')}`,
      };
    }

    const items = Array.from(mergedQuantities.entries()).map(([productId, quantity]) => ({
      productId,
      quantity,
    }));

    try {
      const order = await this.orderRepo.createOrderAtomic({
        userId: context.userId,
        conversationId: context.conversationId,
        customerName,
        customerPhone,
        customerAddress,
        notes,
        items,
      });

      // Best-effort profile sync after atomic commit so order confirmation is never masked
      try {
        await this.userRepo.updateContactDetails(context.userId, {
          fullName: customerName,
          phone: customerPhone,
          address: customerAddress,
        });
      } catch {
        // Pedido ya confirmado en MySQL; perfil se sincronizará en el siguiente turno
      }

      return {
        output: {
          success: true,
          orderCode: order.orderCode,
          status: order.status,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          customerAddress: order.customerAddress,
          totalAmount: order.totalAmount,
          formattedTotal: Money.fromAmount(order.totalAmount).format(),
          items: order.items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            subtotal: it.subtotal,
          })),
        },
        summary: `Pedido ${order.orderCode} registrado (${Money.fromAmount(order.totalAmount).format()})`,
      };
    } catch (error) {
      const message =
        error instanceof AppError
          ? error.message
          : 'No se pudo completar el registro del pedido. Verifica los datos e intenta nuevamente.';
      return {
        output: {
          success: false,
          error: message,
        },
        summary: `Error registrando pedido: ${message}`,
      };
    }
  }
}
