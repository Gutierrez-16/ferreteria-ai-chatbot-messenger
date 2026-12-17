import type {
  VectorDocumentRecord,
  VectorSearchMatch,
} from '../../../domain/entities/faq.entity.js';

export interface VectorStoreStats {
  readonly driver: string;
  readonly documentCount: number;
  readonly dimensions: number;
  readonly dataDir: string;
  readonly ready: boolean;
}

export interface IVectorStore {
  readonly driverName: string;
  initialize(): Promise<void>;
  replaceAll(documents: readonly VectorDocumentRecord[]): Promise<void>;
  search(queryVector: readonly number[], topK: number): Promise<VectorSearchMatch[]>;
  getStats(): Promise<VectorStoreStats>;
}
