import type { Product } from '../entities/product.entity.js';
import { scoreTextMatch } from './text-normalizer.js';

const UNIT_FORMS: Readonly<Record<string, readonly [string, string]>> = {
  bolsa: ['bolsa', 'bolsas'],
  bolsas: ['bolsa', 'bolsas'],
  unidad: ['unidad', 'unidades'],
  unidades: ['unidad', 'unidades'],
  caja: ['caja', 'cajas'],
  cajas: ['caja', 'cajas'],
  galon: ['galón', 'galones'],
  galón: ['galón', 'galones'],
  galones: ['galón', 'galones'],
  par: ['par', 'pares'],
  pares: ['par', 'pares'],
};

/**
 * Formatea una unidad en singular o plural de forma natural en español (DRY).
 */
export function formatSpanishUnit(quantity: number, unit: string): string {
  const key = unit.trim().toLowerCase();
  const forms = UNIT_FORMS[key];
  if (!forms) return unit;
  return quantity === 1 ? forms[0] : forms[1];
}

export function filterCatalogProducts(
  catalog: readonly Product[],
  searchTerm: string,
  minScore = 0.45
): Product[] {
  const cleaned = searchTerm.trim();
  if (!cleaned) return Array.from(catalog);

  return catalog
    .map((product) => ({
      product,
      score: Math.max(
        scoreTextMatch(cleaned, product.name),
        scoreTextMatch(cleaned, `${product.name} ${product.description} ${product.category}`)
      ),
    }))
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.product);
}

export function findBestCatalogProduct(
  catalog: readonly Product[],
  query: string,
  minScore = 0.48
): Product | null {
  let bestProduct: Product | null = null;
  let bestScore = 0;

  for (const product of catalog) {
    const nameScore = scoreTextMatch(query, product.name);
    const fullScore = scoreTextMatch(query, `${product.name} ${product.description}`);
    const score = Math.max(nameScore, fullScore * 0.9);
    if (score > bestScore) {
      bestScore = score;
      bestProduct = product;
    }
  }

  return bestScore >= minScore ? bestProduct : null;
}
