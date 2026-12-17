import crypto from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { IOrderRepository } from '../../../../application/ports/outbound/order-repository.port.js';
import type {
  CreateOrderInput,
  Order,
  OrderItem,
  OrderStatus,
} from '../../../../domain/entities/order.entity.js';
import {
  InsufficientStockError,
  NotFoundError,
  ValidationError,
} from '../../../../domain/errors/domain-error.js';
import { Money } from '../../../../domain/value-objects/money.vo.js';

interface LockedProductRow extends RowDataPacket {
  id: number;
  name: string;
  unit: string;
  price: number;
  stock: number;
  is_active: number;
}

interface OrderRow extends RowDataPacket {
  id: number;
  order_code: string;
  user_id: number;
  conversation_id: number | null;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  status: OrderStatus;
  total_amount: number;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

interface OrderItemRow extends RowDataPacket {
  id: number;
  order_id: number;
  product_id: number;
  product_name_snapshot: string;
  unit_snapshot: string;
  unit_price: number;
  quantity: number;
  subtotal: number;
}

export class MySQLOrderRepository implements IOrderRepository {
  constructor(private readonly pool: Pool) {}

  async createOrderAtomic(input: CreateOrderInput): Promise<Order> {
    if (input.items.length === 0) {
      throw new ValidationError('El pedido debe contener al menos un producto.');
    }

    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();

      // Consolidar cantidades por productId y ordenar IDs para evitar deadlocks en FOR UPDATE
      const qtyByProduct = new Map<number, number>();
      for (const item of input.items) {
        if (!Number.isInteger(item.productId) || item.productId <= 0) {
          throw new ValidationError(`ID de producto inválido: ${item.productId}`);
        }
        if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
          throw new ValidationError(`Cantidad inválida para producto ${item.productId}`);
        }
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.quantity);
      }

      const sortedIds = Array.from(qtyByProduct.keys()).sort((a, b) => a - b);
      const placeholders = sortedIds.map(() => '?').join(', ');

      // Bloqueo pesimista ordenado (ORDER BY id ASC FOR UPDATE) para prevenir deadlocks y sobreventa
      const [lockedProducts] = await conn.execute<LockedProductRow[]>(
        `SELECT id, name, unit, price, stock, is_active
         FROM products
         WHERE id IN (${placeholders})
         ORDER BY id ASC
         FOR UPDATE`,
        sortedIds
      );

      const productMap = new Map<number, LockedProductRow>();
      for (const row of lockedProducts) {
        productMap.set(Number(row.id), row);
      }

      const orderItems: OrderItem[] = [];
      let totalMoney = Money.zero();

      for (const productId of sortedIds) {
        const requestedQty = qtyByProduct.get(productId) ?? 0;
        const product = productMap.get(productId);

        if (!product || !product.is_active) {
          throw new NotFoundError(`El producto ID ${productId} no está disponible en el catálogo.`);
        }

        if (Number(product.stock) < requestedQty) {
          throw new InsufficientStockError(
            `Stock insuficiente para "${product.name}": solicitaste ${requestedQty} y solo hay ${product.stock} ${product.unit} disponibles.`,
            {
              productId,
              productName: product.name,
              requestedQty,
              availableStock: Number(product.stock),
            }
          );
        }

        const unitPrice = Number(product.price);
        const subtotalMoney = Money.fromAmount(unitPrice).multiply(requestedQty);
        totalMoney = totalMoney.add(subtotalMoney);

        orderItems.push({
          productId,
          productName: product.name,
          unit: product.unit,
          unitPrice,
          quantity: requestedQty,
          subtotal: subtotalMoney.amount,
        });
      }

      const orderCode = this.generateOrderCode();

      const [orderResult] = await conn.execute<ResultSetHeader>(
        `INSERT INTO orders (
           order_code, user_id, conversation_id, customer_name, customer_phone, customer_address, status, total_amount, notes
         ) VALUES (?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`,
        [
          orderCode,
          input.userId,
          input.conversationId ?? null,
          input.customerName,
          input.customerPhone,
          input.customerAddress,
          totalMoney.amount,
          input.notes ?? null,
        ]
      );

      const orderId = Number(orderResult.insertId);

      for (const item of orderItems) {
        await conn.execute(
          `INSERT INTO order_items (
             order_id, product_id, product_name_snapshot, unit_snapshot, unit_price, quantity, subtotal
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            orderId,
            item.productId,
            item.productName,
            item.unit,
            item.unitPrice,
            item.quantity,
            item.subtotal,
          ]
        );

        const [updateResult] = await conn.execute<ResultSetHeader>(
          `UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`,
          [item.quantity, item.productId, item.quantity]
        );
        if (updateResult.affectedRows !== 1) {
          throw new InsufficientStockError(
            `No fue posible descontar stock para "${item.productName}".`
          );
        }
      }

      await conn.commit();

      const saved = await this.findByOrderCode(orderCode);
      if (!saved) {
        throw new NotFoundError(`No se pudo recuperar el pedido ${orderCode}.`);
      }
      return saved;
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  }

  async findByUserId(userId: number, limit = 10): Promise<Order[]> {
    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 50)) : 10;
    const [rows] = await this.pool.execute<OrderRow[]>(
      `SELECT id, order_code, user_id, conversation_id, customer_name, customer_phone, customer_address, status, total_amount, notes, created_at, updated_at
       FROM orders
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT ${safeLimit}`,
      [userId]
    );
    return this.hydrateOrders(rows);
  }

  async findByOrderCode(orderCode: string): Promise<Order | null> {
    const [rows] = await this.pool.execute<OrderRow[]>(
      `SELECT id, order_code, user_id, conversation_id, customer_name, customer_phone, customer_address, status, total_amount, notes, created_at, updated_at
       FROM orders
       WHERE order_code = ?
       LIMIT 1`,
      [orderCode]
    );
    if (rows.length === 0) return null;
    const hydrated = await this.hydrateOrders(rows);
    return hydrated[0] ?? null;
  }

  async listAll(limit = 50): Promise<Order[]> {
    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 200)) : 50;
    const [rows] = await this.pool.execute<OrderRow[]>(
      `SELECT id, order_code, user_id, conversation_id, customer_name, customer_phone, customer_address, status, total_amount, notes, created_at, updated_at
       FROM orders
       ORDER BY id DESC
       LIMIT ${safeLimit}`
    );
    return this.hydrateOrders(rows);
  }

  private async hydrateOrders(orderRows: OrderRow[]): Promise<Order[]> {
    if (orderRows.length === 0) return [];
    const orderIds = orderRows.map((o) => Number(o.id));
    const placeholders = orderIds.map(() => '?').join(', ');

    const [itemRows] = await this.pool.execute<OrderItemRow[]>(
      `SELECT id, order_id, product_id, product_name_snapshot, unit_snapshot, unit_price, quantity, subtotal
       FROM order_items
       WHERE order_id IN (${placeholders})
       ORDER BY id ASC`,
      orderIds
    );

    const itemsByOrder = new Map<number, OrderItem[]>();
    for (const row of itemRows) {
      const orderId = Number(row.order_id);
      const list = itemsByOrder.get(orderId) ?? [];
      list.push({
        id: Number(row.id),
        orderId,
        productId: Number(row.product_id),
        productName: row.product_name_snapshot,
        unit: row.unit_snapshot,
        unitPrice: Number(row.unit_price),
        quantity: Number(row.quantity),
        subtotal: Number(row.subtotal),
      });
      itemsByOrder.set(orderId, list);
    }

    return orderRows.map((row) => ({
      id: Number(row.id),
      orderCode: row.order_code,
      userId: Number(row.user_id),
      conversationId: row.conversation_id !== null ? Number(row.conversation_id) : null,
      customerName: row.customer_name,
      customerPhone: row.customer_phone,
      customerAddress: row.customer_address,
      status: row.status,
      totalAmount: Number(row.total_amount),
      notes: row.notes,
      items: itemsByOrder.get(Number(row.id)) ?? [],
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    }));
  }

  private generateOrderCode(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `PED-${y}${m}${d}-${rand}`;
  }
}
