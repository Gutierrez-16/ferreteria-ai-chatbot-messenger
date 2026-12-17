import { Money } from '../value-objects/money.vo.js';

export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'delivered' | 'cancelled';

export interface OrderItem {
  readonly id?: number;
  readonly orderId?: number;
  readonly productId: number;
  readonly productName: string;
  readonly unit: string;
  readonly unitPrice: number;
  readonly quantity: number;
  readonly subtotal: number;
}

export interface Order {
  readonly id: number;
  readonly orderCode: string;
  readonly userId: number;
  readonly conversationId: number | null;
  readonly customerName: string;
  readonly customerPhone: string;
  readonly customerAddress: string;
  readonly status: OrderStatus;
  readonly totalAmount: number;
  readonly notes: string | null;
  readonly items: readonly OrderItem[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateOrderInput {
  readonly userId: number;
  readonly conversationId?: number | null;
  readonly customerName: string;
  readonly customerPhone: string;
  readonly customerAddress: string;
  readonly notes?: string | null;
  readonly items: ReadonlyArray<{
    readonly productId: number;
    readonly quantity: number;
  }>;
}

export function calculateOrderTotal(items: readonly OrderItem[]): Money {
  return items.reduce(
    (acc, item) => acc.add(Money.fromAmount(item.unitPrice).multiply(item.quantity)),
    Money.zero()
  );
}
