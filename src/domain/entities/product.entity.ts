import { Money } from '../value-objects/money.vo.js';

export interface ProductProps {
  readonly id: number;
  readonly sku: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly unit: string;
  readonly price: number;
  readonly stock: number;
  readonly isActive: boolean;
  readonly createdAt?: Date;
  readonly updatedAt?: Date;
}

export class Product {
  constructor(private readonly props: ProductProps) {}

  get id(): number {
    return this.props.id;
  }

  get sku(): string {
    return this.props.sku;
  }

  get name(): string {
    return this.props.name;
  }

  get description(): string {
    return this.props.description;
  }

  get category(): string {
    return this.props.category;
  }

  get unit(): string {
    return this.props.unit;
  }

  get price(): number {
    return this.props.price;
  }

  get stock(): number {
    return this.props.stock;
  }

  get isActive(): boolean {
    return this.props.isActive;
  }

  get formattedPrice(): string {
    return Money.fromAmount(this.props.price).format();
  }

  hasSufficientStock(requestedQty: number): boolean {
    return this.props.isActive && Number.isInteger(requestedQty) && requestedQty > 0 && this.props.stock >= requestedQty;
  }

  toJSON(): ProductProps & { formattedPrice: string } {
    return {
      ...this.props,
      formattedPrice: this.formattedPrice,
    };
  }
}
