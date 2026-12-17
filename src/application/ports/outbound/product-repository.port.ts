import type { Product } from '../../../domain/entities/product.entity.js';

export interface UpdateProductInput {
  readonly price?: number;
  readonly stock?: number;
  readonly description?: string;
}

export interface IProductRepository {
  findAllActive(): Promise<Product[]>;
  findById(id: number): Promise<Product | null>;
  findByIds(ids: number[]): Promise<Product[]>;
  searchByQuery(query: string): Promise<Product[]>;
  updateProduct(id: number, input: UpdateProductInput): Promise<Product>;
}
