import type { Pool, RowDataPacket } from 'mysql2/promise';
import type {
  IProductRepository,
  UpdateProductInput,
} from '../../../../application/ports/outbound/product-repository.port.js';
import { Product } from '../../../../domain/entities/product.entity.js';
import { NotFoundError, ValidationError } from '../../../../domain/errors/domain-error.js';

interface ProductRow extends RowDataPacket {
  id: number;
  sku: string;
  name: string;
  description: string;
  category: string;
  unit: string;
  price: number;
  stock: number;
  is_active: number;
  created_at: Date;
  updated_at: Date;
}

export class MySQLProductRepository implements IProductRepository {
  constructor(private readonly pool: Pool) {}

  async findAllActive(): Promise<Product[]> {
    const [rows] = await this.pool.execute<ProductRow[]>(
      `SELECT id, sku, name, description, category, unit, price, stock, is_active, created_at, updated_at
       FROM products
       WHERE is_active = 1
       ORDER BY id ASC`
    );
    return rows.map((row) => this.mapRow(row));
  }

  async findById(id: number): Promise<Product | null> {
    const [rows] = await this.pool.execute<ProductRow[]>(
      `SELECT id, sku, name, description, category, unit, price, stock, is_active, created_at, updated_at
       FROM products
       WHERE id = ?
       LIMIT 1`,
      [id]
    );
    const first = rows[0];
    return first ? this.mapRow(first) : null;
  }

  async findByIds(ids: number[]): Promise<Product[]> {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(', ');
    const [rows] = await this.pool.execute<ProductRow[]>(
      `SELECT id, sku, name, description, category, unit, price, stock, is_active, created_at, updated_at
       FROM products
       WHERE id IN (${placeholders})`,
      ids
    );
    return rows.map((row) => this.mapRow(row));
  }

  async searchByQuery(query: string): Promise<Product[]> {
    const escaped = query.trim().slice(0, 100).replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const likePattern = `%${escaped}%`;
    const [rows] = await this.pool.execute<ProductRow[]>(
      `SELECT id, sku, name, description, category, unit, price, stock, is_active, created_at, updated_at
       FROM products
       WHERE is_active = 1 AND (name LIKE ? ESCAPE '\\\\' OR description LIKE ? ESCAPE '\\\\' OR category LIKE ? ESCAPE '\\\\')
       ORDER BY id ASC`,
      [likePattern, likePattern, likePattern]
    );
    return rows.map((row) => this.mapRow(row));
  }

  async updateProduct(id: number, input: UpdateProductInput): Promise<Product> {
    const existing = await this.findById(id);
    if (!existing) {
      throw new NotFoundError(`Producto ID ${id} no encontrado.`);
    }

    const nextPrice = input.price ?? existing.price;
    const nextStock = input.stock ?? existing.stock;
    const nextDescription = input.description ?? existing.description;

    if (!Number.isFinite(nextPrice) || nextPrice < 0) {
      throw new ValidationError('El precio debe ser un número mayor o igual a 0.');
    }
    if (!Number.isInteger(nextStock) || nextStock < 0) {
      throw new ValidationError('El stock debe ser un entero mayor o igual a 0.');
    }

    await this.pool.execute(
      `UPDATE products SET price = ?, stock = ?, description = ? WHERE id = ?`,
      [nextPrice, nextStock, nextDescription, id]
    );

    const updated = await this.findById(id);
    if (!updated) {
      throw new NotFoundError(`Producto ID ${id} no encontrado tras actualizar.`);
    }
    return updated;
  }

  private mapRow(row: ProductRow): Product {
    return new Product({
      id: Number(row.id),
      sku: row.sku,
      name: row.name,
      description: row.description,
      category: row.category,
      unit: row.unit,
      price: Number(row.price),
      stock: Number(row.stock),
      isActive: Boolean(row.is_active),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
  }
}
