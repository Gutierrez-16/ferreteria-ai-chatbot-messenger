import type { VectorSearchMatch } from '../../domain/entities/faq.entity.js';
import type { IEmbeddingProvider } from '../ports/outbound/embedding-provider.port.js';
import type { IVectorStore } from '../ports/outbound/vector-store.port.js';

export interface KnowledgeSearchResult {
  readonly query: string;
  readonly vectorDriver: string;
  readonly embeddingProvider: string;
  readonly matches: readonly VectorSearchMatch[];
}

export class SearchKnowledgeBaseUseCase {
  constructor(
    private readonly embeddingProvider: IEmbeddingProvider,
    private readonly vectorStore: IVectorStore,
    private readonly minSimilarity: number
  ) {}

  async execute(query: string, topK = 4, minSimilarityOverride?: number): Promise<KnowledgeSearchResult> {
    const cleaned = query.trim();
    if (!cleaned) {
      return {
        query: cleaned,
        vectorDriver: this.vectorStore.driverName,
        embeddingProvider: this.embeddingProvider.providerName,
        matches: [],
      };
    }

    const queryVector = await this.embeddingProvider.embedText(cleaned);
    const rawMatches = await this.vectorStore.search(queryVector, topK);
    const threshold = minSimilarityOverride ?? this.minSimilarity;
    const filtered = rawMatches.filter((m) => m.score >= threshold);

    return {
      query: cleaned,
      vectorDriver: this.vectorStore.driverName,
      embeddingProvider: this.embeddingProvider.providerName,
      matches: filtered,
    };
  }
}
