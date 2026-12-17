import { BUSINESS_RULES } from '../constants/business-rules.js';

export class Money {
  private readonly cents: number;

  private constructor(cents: number) {
    this.cents = cents;
  }

  static fromAmount(amount: number): Money {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error(`Monto monetario inválido: ${amount}`);
    }
    return new Money(Math.round(amount * 100));
  }

  static zero(): Money {
    return new Money(0);
  }

  get amount(): number {
    return this.cents / 100;
  }

  add(other: Money): Money {
    return new Money(this.cents + other.cents);
  }

  multiply(quantity: number): Money {
    if (!Number.isInteger(quantity) || quantity < 0) {
      throw new Error(`Cantidad inválida para multiplicación monetaria: ${quantity}`);
    }
    return new Money(this.cents * quantity);
  }

  format(): string {
    return `${BUSINESS_RULES.CURRENCY_SYMBOL} ${this.amount.toFixed(2)}`;
  }
}
