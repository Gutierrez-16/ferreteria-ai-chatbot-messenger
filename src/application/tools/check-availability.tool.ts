import { BUSINESS_RULES } from '../../domain/constants/business-rules.js';
import {
  findBestCatalogProduct,
  formatSpanishUnit,
} from '../../domain/utils/product-matcher.js';
import { Money } from '../../domain/value-objects/money.vo.js';
import type { IProductRepository } from '../ports/outbound/product-repository.port.js';
import type { IChatbotTool, ToolExecutionResult } from './tool.interface.js';

interface RequestedLine {
  product_query: string;
  quantity: number;
}

export interface AvailabilityItemResult {
  readonly requestedQuery: string;
  readonly requestedQuantity: number;
  readonly status: 'available' | 'insufficient_stock' | 'not_found';
  readonly productId: number | null;
  readonly productName: string | null;
  readonly unit: string | null;
  readonly unitPrice: number | null;
  readonly availableStock: number;
  readonly subtotal: number;
  readonly note: string;
}

export class CheckAvailabilityTool implements IChatbotTool {
  readonly definition = {
    name: 'check_order_availability',
    description:
      'Verifica en MySQL la disponibilidad y stock real para uno o varios productos solicitados a la vez, y calcula el resumen detallado del pedido (precios unitarios, subtotales y total en S/).',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: 'Lista de productos y cantidades solicitadas por el cliente.',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              product_query: {
                type: 'string',
                description: 'Nombre o descripción del producto solicitado por el cliente.',
              },
              quantity: {
                type: 'integer',
                description: 'Cantidad solicitada (mínimo 1).',
                minimum: 1,
              },
            },
            required: ['product_query', 'quantity'],
            additionalProperties: false,
          },
        },
      },
      required: ['items'],
      additionalProperties: false,
    },
  };

  constructor(private readonly productRepo: IProductRepository) {}

  async execute(args: Record<string, unknown>): Promise<ToolExecutionResult> {
    const rawItems = Array.isArray(args.items) ? args.items : [];
    const parsedItems: RequestedLine[] = rawItems
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const record = entry as Record<string, unknown>;
        const query = typeof record.product_query === 'string' ? record.product_query.trim() : '';
        const quantity =
          typeof record.quantity === 'number' && Number.isFinite(record.quantity)
            ? Math.max(1, Math.trunc(record.quantity))
            : 1;
        return query ? { product_query: query, quantity } : null;
      })
      .filter((x): x is RequestedLine => x !== null);

    if (parsedItems.length === 0) {
      return {
        output: {
          allAvailable: false,
          error: 'Debes indicar al menos un producto y su cantidad para verificar stock.',
        },
        summary: 'Lista de productos vacía',
      };
    }

    const catalog = await this.productRepo.findAllActive();

    // Consolidar cantidades por productId para prevenir inconsistencias en líneas duplicadas
    const consolidatedByProductId = new Map<
      number,
      { product: NonNullable<ReturnType<typeof findBestCatalogProduct>>; quantity: number; query: string }
    >();
    const unmatchedLines: RequestedLine[] = [];

    for (const line of parsedItems) {
      const matched = findBestCatalogProduct(catalog, line.product_query, 0.48);
      if (!matched) {
        unmatchedLines.push(line);
        continue;
      }
      const prev = consolidatedByProductId.get(matched.id);
      if (prev) {
        prev.quantity += line.quantity;
      } else {
        consolidatedByProductId.set(matched.id, {
          product: matched,
          quantity: line.quantity,
          query: line.product_query,
        });
      }
    }

    const results: AvailabilityItemResult[] = [];
    let totalMoney = Money.zero();
    let allAvailable = true;

    for (const { product, quantity, query } of consolidatedByProductId.values()) {
      const formattedUnit = formatSpanishUnit(quantity, product.unit);

      if (!product.hasSufficientStock(quantity)) {
        allAvailable = false;
        results.push({
          requestedQuery: query,
          requestedQuantity: quantity,
          status: 'insufficient_stock',
          productId: product.id,
          productName: product.name,
          unit: formattedUnit,
          unitPrice: product.price,
          availableStock: product.stock,
          subtotal: 0,
          note:
            product.stock === 0
              ? BUSINESS_RULES.OUT_OF_STOCK_NOTICE
              : `Solo contamos con ${product.stock} ${formatSpanishUnit(product.stock, product.unit)} disponibles de ${product.name}.`,
        });
        continue;
      }

      const lineSubtotal = Money.fromAmount(product.price).multiply(quantity);
      totalMoney = totalMoney.add(lineSubtotal);

      results.push({
        requestedQuery: query,
        requestedQuantity: quantity,
        status: 'available',
        productId: product.id,
        productName: product.name,
        unit: formattedUnit,
        unitPrice: product.price,
        availableStock: product.stock,
        subtotal: lineSubtotal.amount,
        note: 'Disponible',
      });
    }

    for (const line of unmatchedLines) {
      allAvailable = false;
      results.push({
        requestedQuery: line.product_query,
        requestedQuantity: line.quantity,
        status: 'not_found',
        productId: null,
        productName: null,
        unit: null,
        unitPrice: null,
        availableStock: 0,
        subtotal: 0,
        note: BUSINESS_RULES.OUT_OF_STOCK_NOTICE,
      });
    }

    const availableCount = results.filter((r) => r.status === 'available').length;

    return {
      output: {
        allAvailable,
        currency: BUSINESS_RULES.CURRENCY_SYMBOL,
        items: results,
        totalAmount: totalMoney.amount,
        formattedTotal: totalMoney.format(),
        requiredCustomerFields: BUSINESS_RULES.REQUIRED_ORDER_FIELDS,
      },
      summary: `Verificados ${results.length} ítems (${availableCount} disponibles, total ${totalMoney.format()})`,
    };
  }
}
