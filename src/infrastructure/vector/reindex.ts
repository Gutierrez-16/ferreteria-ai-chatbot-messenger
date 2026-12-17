import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IndexKnowledgeBaseUseCase } from '../../application/use-cases/index-knowledge-base.use-case.js';
import { EmbeddingProviderFactory } from '../ai/embedding-provider.factory.js';
import { ConfigSingleton } from '../config/env.config.js';
import { MySQLPoolSingleton } from '../database/mysql/mysql-connection.singleton.js';
import { MySQLFaqRepository } from '../database/mysql/repositories/mysql-faq.repository.js';
import { LoggerSingleton } from '../logging/pino.logger.js';
import { VectorStoreFactory } from './vector-store.factory.js';

export async function runVectorReindex(): Promise<void> {
  const config = ConfigSingleton.getInstance();
  const logger = LoggerSingleton.getInstance();
  const pool = MySQLPoolSingleton.getPool();
  const faqRepo = new MySQLFaqRepository(pool);
  const embeddingProvider = EmbeddingProviderFactory.create(config, logger);
  const vectorStore = await VectorStoreFactory.create(config, logger);

  const useCase = new IndexKnowledgeBaseUseCase(faqRepo, embeddingProvider, vectorStore, logger);
  const result = await useCase.execute();
  logger.info({ ...result }, 'Reindexación vectorial completada');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runVectorReindex()
    .then(async () => {
      await MySQLPoolSingleton.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Error reindexando base vectorial:', err);
      await MySQLPoolSingleton.close();
      process.exit(1);
    });
}
