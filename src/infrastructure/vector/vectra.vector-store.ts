import fs from 'node:fs/promises';
import path from 'node:path';
import { LocalIndex } from 'vectra';
import type {
  IVectorStore,
  VectorStoreStats,
} from '../../application/ports/outbound/vector-store.port.js';
import type {
  VectorDocumentRecord,
  VectorSearchMatch,
} from '../../domain/entities/faq.entity.js';

/**
 * Strategy Adapter: Base de datos vectorial pura en TypeScript (Vectra) como alternativa/fallback sin binarios nativos.
 */
export class VectraVectorStore implements IVectorStore {
  readonly driverName = 'vectra';
  private readonly indexDir: string;
  private readonly index: LocalIndex;
  private cachedDimensions = 0;

  constructor(baseDataDir: string) {
    this.indexDir = path.join(baseDataDir, 'vectra');
    this.index = new LocalIndex(this.indexDir);
  }

  async initialize(): Promise<void> {
    await fs.mkdir(this.indexDir, { recursive: true });
    if (!(await this.index.isIndexCreated())) {
      await this.index.createIndex();
    }
    const items = await this.index.listItems();
    if (items[0]?.vector) {
      this.cachedDimensions = items[0].vector.length;
    }
  }

  async replaceAll(documents: readonly VectorDocumentRecord[]): Promise<void> {
    await fs.mkdir(this.indexDir, { recursive: true });
    if (await this.index.isIndexCreated()) {
      await this.index.deleteIndex();
    }
    await this.index.createIndex();

    if (documents.length === 0) return;

    this.cachedDimensions = documents[0]?.vector.length ?? 0;
    await this.index.beginUpdate();
    try {
      for (const doc of documents) {
        await this.index.insertItem({
          id: doc.id,
          vector: Array.from(doc.vector),
          metadata: {
            faqCode: doc.faqCode,
            category: doc.category,
            question: doc.question,
            answer: doc.answer,
          },
        });
      }
      await this.index.endUpdate();
    } catch (error) {
      this.index.cancelUpdate();
      throw error;
    }
  }

  async search(queryVector: readonly number[], topK: number): Promise<VectorSearchMatch[]> {
    if (!(await this.index.isIndexCreated()) || queryVector.length === 0) {
      return [];
    }

    const hits = await this.index.queryItems(Array.from(queryVector), '', Math.max(1, topK));

    return hits.map((hit) => ({
      id: String(hit.item.id),
      faqCode: String(hit.item.metadata.faqCode ?? ''),
      category: String(hit.item.metadata.category ?? ''),
      question: String(hit.item.metadata.question ?? ''),
      answer: String(hit.item.metadata.answer ?? ''),
      score: Number(hit.score),
    }));
  }

  async getStats(): Promise<VectorStoreStats> {
    const exists = await this.index.isIndexCreated();
    const items = exists ? await this.index.listItems() : [];
    if (items[0]?.vector && this.cachedDimensions === 0) {
      this.cachedDimensions = items[0].vector.length;
    }
    return {
      driver: this.driverName,
      documentCount: items.length,
      dimensions: this.cachedDimensions,
      dataDir: this.indexDir,
      ready: items.length > 0,
    };
  }
}
