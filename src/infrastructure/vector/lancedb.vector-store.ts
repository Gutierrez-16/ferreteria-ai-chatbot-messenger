import fs from 'node:fs/promises';
import path from 'node:path';
import * as lancedb from '@lancedb/lancedb';
import type {
  IVectorStore,
  VectorStoreStats,
} from '../../application/ports/outbound/vector-store.port.js';
import type {
  VectorDocumentRecord,
  VectorSearchMatch,
} from '../../domain/entities/faq.entity.js';

const TABLE_NAME = 'ferreteria_faqs';

interface LanceFaqRow extends Record<string, unknown> {
  id: string;
  faqCode: string;
  category: string;
  question: string;
  answer: string;
  text: string;
  vector: number[];
}

interface LanceSearchRow {
  id: string;
  faqCode: string;
  category: string;
  question: string;
  answer: string;
  _distance: number;
}

/**
 * Strategy Adapter: Base de datos vectorial local serverless usando LanceDB (Apache Arrow).
 */
export class LanceDbVectorStore implements IVectorStore {
  readonly driverName = 'lancedb';
  private readonly dbDir: string;
  private connection: lancedb.Connection | null = null;
  private table: lancedb.Table | null = null;
  private cachedDimensions = 0;

  constructor(baseDataDir: string) {
    this.dbDir = path.join(baseDataDir, 'lancedb');
  }

  async initialize(): Promise<void> {
    await fs.mkdir(this.dbDir, { recursive: true });
    this.connection = await lancedb.connect(this.dbDir);
    const tables = await this.connection.tableNames();
    if (tables.includes(TABLE_NAME)) {
      this.table = await this.connection.openTable(TABLE_NAME);
      const sample = await this.table.query().limit(1).toArray();
      const firstRow = sample[0] as { vector?: { length?: number } } | undefined;
      if (firstRow?.vector && typeof firstRow.vector.length === 'number') {
        this.cachedDimensions = firstRow.vector.length;
      }
    }
  }

  async replaceAll(documents: readonly VectorDocumentRecord[]): Promise<void> {
    if (!this.connection) {
      await this.initialize();
    }
    if (!this.connection || documents.length === 0) return;

    const rows: LanceFaqRow[] = documents.map((doc) => ({
      id: doc.id,
      faqCode: doc.faqCode,
      category: doc.category,
      question: doc.question,
      answer: doc.answer,
      text: doc.text,
      vector: Array.from(doc.vector),
    }));

    this.cachedDimensions = rows[0]?.vector.length ?? 0;
    this.table = await this.connection.createTable(TABLE_NAME, rows, {
      mode: 'overwrite',
    });
  }

  async search(queryVector: readonly number[], topK: number): Promise<VectorSearchMatch[]> {
    if (!this.table) {
      await this.initialize();
    }
    if (!this.table || queryVector.length === 0) return [];

    const rawHits = (await this.table
      .vectorSearch(Array.from(queryVector))
      .distanceType('cosine')
      .select(['id', 'faqCode', 'category', 'question', 'answer', '_distance'])
      .limit(Math.max(1, topK))
      .toArray()) as LanceSearchRow[];

    return rawHits
      .map((row) => {
        const cosineDistance = Number.isFinite(row._distance) ? Number(row._distance) : 1;
        const similarity = Math.max(-1, Math.min(1, 1 - cosineDistance));
        return {
          id: String(row.id),
          faqCode: String(row.faqCode),
          category: String(row.category),
          question: String(row.question),
          answer: String(row.answer),
          score: similarity,
        };
      })
      .sort((a, b) => b.score - a.score);
  }

  async getStats(): Promise<VectorStoreStats> {
    if (!this.connection) {
      await this.initialize();
    }
    const count = this.table ? await this.table.countRows() : 0;
    return {
      driver: this.driverName,
      documentCount: count,
      dimensions: this.cachedDimensions,
      dataDir: this.dbDir,
      ready: count > 0,
    };
  }
}
