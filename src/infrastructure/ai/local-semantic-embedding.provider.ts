import type { IEmbeddingProvider } from '../../application/ports/outbound/embedding-provider.port.js';
import { normalizeSpanishText, tokenizeSpanish } from '../../domain/utils/text-normalizer.js';

const DOMAIN_SYNONYM_GROUPS: ReadonlyArray<readonly string[]> = [
  ['horario', 'hora', 'abren', 'cierran', 'atencion', 'atienden', 'sabado', 'lunes'],
  ['domingo', 'feriado', 'festivo', 'descanso'],
  ['fuera', 'noche', 'madrugada', 'solicitud', 'habil'],
  ['pago', 'pagar', 'metodo', 'yape', 'plin', 'transferencia', 'tarjeta', 'efectivo'],
  ['domicilio', 'delivery', 'envio', 'entrega', 'casa', 'reparto', 'despacho'],
  ['registrar', 'requisito', 'dato', 'informacion', 'celular', 'direccion', 'nombre'],
  ['fierro', 'corrugado', 'varilla', 'acero', 'columna', 'viga', 'losa', 'refuerzo'],
  ['cemento', 'portland', 'resistente', 'resistencia', 'estructura', 'construccion', 'durabilidad'],
  ['pintura', 'latex', 'interior', 'olor', 'secado', 'limpieza', 'acabado', 'pared', 'muro'],
  ['herramienta', 'basica', 'domestico', 'hogar', 'casa', 'taladro', 'cinta', 'brocha', 'llave', 'guante', 'destornillador'],
  ['foco', 'led', 'bombilla', 'luz', 'energia', 'consumo', 'calor', 'tradicional', 'incandescente', 'beneficio'],
];

/**
 * Strategy Adapter (Offline Fallback):
 * Genera embeddings densos L2-normalizados de 384 dimensiones usando hashing semántico
 * con expansión léxica ferretera en español y n-gramas de caracteres.
 * Permite ejecutar búsqueda real por similitud coseno en LanceDB/Vectra incluso sin OPENAI_API_KEY.
 */
export class LocalSemanticEmbeddingProvider implements IEmbeddingProvider {
  readonly providerName = 'local-semantic-fallback';
  readonly modelName = 'local-spanish-semantic-hash-384d';
  readonly dimensions = 384;

  async embedText(text: string): Promise<number[]> {
    const vector = new Float64Array(this.dimensions);
    const tokens = tokenizeSpanish(text, true);
    const normalized = normalizeSpanishText(text);

    // 1. Tokens normalizados (peso fuerte)
    for (const token of tokens) {
      this.addHashedFeature(vector, `tok:${token}`, 2.5);

      // Bigrama / trigrama de caracteres para tolerar errores tipográficos
      if (token.length >= 4) {
        for (let i = 0; i <= token.length - 3; i++) {
          this.addHashedFeature(vector, `tri:${token.slice(i, i + 3)}`, 0.45);
        }
      }
    }

    // 2. Conceptos semánticos de dominio (sinónimos ferreteros)
    for (let groupIdx = 0; groupIdx < DOMAIN_SYNONYM_GROUPS.length; groupIdx++) {
      const group = DOMAIN_SYNONYM_GROUPS[groupIdx];
      if (!group) continue;
      let hits = 0;
      for (const kw of group) {
        if (normalized.includes(kw)) {
          hits += 1;
        }
      }
      if (hits > 0) {
        this.addHashedFeature(vector, `concept:${groupIdx}`, 3.0 * Math.min(hits, 3));
      }
    }

    // 3. Normalización L2 para distancia coseno exacta
    let normSq = 0;
    for (let i = 0; i < this.dimensions; i++) {
      const v = vector[i] ?? 0;
      normSq += v * v;
    }

    const norm = Math.sqrt(normSq) || 1;
    const result: number[] = new Array(this.dimensions);
    for (let i = 0; i < this.dimensions; i++) {
      result[i] = (vector[i] ?? 0) / norm;
    }
    return result;
  }

  async embedBatch(texts: readonly string[]): Promise<number[][]> {
    return Promise.all(texts.map((text) => this.embedText(text)));
  }

  private addHashedFeature(vector: Float64Array, feature: string, weight: number): void {
    const h1 = this.fnv1a(feature, 2166136261);
    const h2 = this.fnv1a(feature, 374761393);
    const idx = h1 % this.dimensions;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vector[idx] = (vector[idx] ?? 0) + sign * weight;
  }

  private fnv1a(str: string, seed: number): number {
    let hash = seed >>> 0;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash >>> 0;
  }
}
