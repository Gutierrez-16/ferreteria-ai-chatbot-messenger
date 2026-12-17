import type { ILogger } from '../../application/ports/outbound/logger.port.js';
import type { IVectorStore } from '../../application/ports/outbound/vector-store.port.js';
import type { AppConfig } from '../config/env.config.js';
import { LanceDbVectorStore } from './lancedb.vector-store.js';
import { VectraVectorStore } from './vectra.vector-store.js';

/**
 * Factory Pattern: instancia la estrategia de Base de Datos Vectorial adecuada (LanceDB o Vectra).
 */
export class VectorStoreFactory {
  static async create(config: AppConfig, logger: ILogger): Promise<IVectorStore> {
    if (config.VECTOR_STORE_DRIVER === 'vectra') {
      const vectra = new VectraVectorStore(config.resolvedVectorDataDir);
      await vectra.initialize();
      logger.info({ driver: 'vectra' }, 'VectorStore inicializado (Vectra)');
      return vectra;
    }

    try {
      const lancedb = new LanceDbVectorStore(config.resolvedVectorDataDir);
      await lancedb.initialize();
      logger.info({ driver: 'lancedb' }, 'VectorStore inicializado (LanceDB)');
      return lancedb;
    } catch (error) {
      if (config.VECTOR_STORE_DRIVER === 'lancedb') {
        throw error;
      }
      logger.warn(
        { err: error },
        'LanceDB no disponible en este entorno; activando fallback VectraVectorStore'
      );
      const vectra = new VectraVectorStore(config.resolvedVectorDataDir);
      await vectra.initialize();
      return vectra;
    }
  }
}
