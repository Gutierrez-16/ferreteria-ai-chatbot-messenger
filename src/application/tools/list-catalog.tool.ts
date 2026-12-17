import { filterCatalogProducts } from '../../domain/utils/product-matcher.js';
import type { IProductRepository } from '../ports/outbound/product-repository.port.js';
import type { IChatbotTool, ToolExecutionResult } from './tool.interface.js';

export class ListCatalogTool implements IChatbotTool {
  readonly definition = {
    name: 'list_catalog_products',
    description:
      'Consulta la base de datos MySQL para obtener el catálogo actualizado de productos de la ferretería, incluyendo ID, nombre, descripción, precio unitario en S/ y stock real disponible.',
    parameters: {
      type: 'object',
      properties: {
        search_term: {
          type: 'string',
          description:
            'Término opcional para filtrar productos específicos (ej. "cemento", "pintura", "taladro"). Déjalo vacío para listar todo el catálogo.',
        },
      },
      required: [],
      additionalProperties: false,
    },
  };

  constructor(private readonly productRepo: IProductRepository) {}

  async execute(args: Record<string, unknown>): Promise<ToolExecutionResult> {
    const searchTerm = typeof args.search_term === 'string' ? args.search_term.trim() : '';
    const allProducts = await this.productRepo.findAllActive();

    const products = searchTerm ? filterCatalogProducts(allProducts, searchTerm, 0.45) : allProducts;

    return {
      output: {
        totalCatalogProducts: allProducts.length,
        matchedCount: products.length,
        searchTerm: searchTerm || null,
        products: products.map((p) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          description: p.description,
          category: p.category,
          unit: p.unit,
          price: p.price,
          formattedPrice: p.formattedPrice,
          stock: p.stock,
          inStock: p.stock > 0,
        })),
      },
      summary: searchTerm
        ? `${products.length} producto(s) encontrados para "${searchTerm}"`
        : `${products.length} productos activos cargados desde MySQL`,
    };
  }
}
