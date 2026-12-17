import { Money } from '../../domain/value-objects/money.vo.js';
import type { IOrderRepository } from '../ports/outbound/order-repository.port.js';
import type { IChatbotTool, ToolExecutionContext, ToolExecutionResult } from './tool.interface.js';

export class GetCustomerOrdersTool implements IChatbotTool {
  readonly definition = {
    name: 'get_customer_order_history',
    description:
      'Consulta en MySQL los pedidos registrados previamente por el cliente actual, incluyendo código, estado, dirección, productos y monto total.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
  };

  constructor(private readonly orderRepo: IOrderRepository) {}

  async execute(
    _args: Record<string, unknown>,
    context: ToolExecutionContext
  ): Promise<ToolExecutionResult> {
    const orders = await this.orderRepo.findByUserId(context.userId, 5);

    return {
      output: {
        count: orders.length,
        orders: orders.map((order) => ({
          orderCode: order.orderCode,
          status: order.status,
          totalAmount: order.totalAmount,
          formattedTotal: Money.fromAmount(order.totalAmount).format(),
          customerAddress: order.customerAddress,
          createdAt: order.createdAt.toISOString(),
          items: order.items.map((item) => ({
            productName: item.productName,
            quantity: item.quantity,
            subtotal: item.subtotal,
          })),
        })),
      },
      summary: `${orders.length} pedido(s) consultados en MySQL`,
    };
  }
}
