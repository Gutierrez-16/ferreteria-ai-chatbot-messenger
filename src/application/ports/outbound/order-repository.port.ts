import type { CreateOrderInput, Order } from '../../../domain/entities/order.entity.js';

export interface IOrderRepository {
  createOrderAtomic(input: CreateOrderInput): Promise<Order>;
  findByUserId(userId: number, limit?: number): Promise<Order[]>;
  findByOrderCode(orderCode: string): Promise<Order | null>;
  listAll(limit?: number): Promise<Order[]>;
}
