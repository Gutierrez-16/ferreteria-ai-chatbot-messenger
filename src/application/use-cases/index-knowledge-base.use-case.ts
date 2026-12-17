import type { VectorDocumentRecord } from '../../domain/entities/faq.entity.js';
import type { IEmbeddingProvider } from '../ports/outbound/embedding-provider.port.js';
import type { IFaqRepository } from '../ports/outbound/faq-repository.port.js';
import type { ILogger } from '../ports/outbound/logger.port.js';
import type { IVectorStore } from '../ports/outbound/vector-store.port.js';

export interface ReindexResult {
  readonly indexedCount: number;
  readonly vectorDriver: string;
  readonly embeddingProvider: string;
  readonly embeddingModel: string;
  readonly dimensions: number;
  readonly syncedAt: string;
}

export class IndexKnowledgeBaseUseCase {
  constructor(
    private readonly faqRepo: IFaqRepository,
    private readonly embeddingProvider: IEmbeddingProvider,
    private readonly vectorStore: IVectorStore,
    private readonly logger: ILogger
  ) {}

  async execute(): Promise<ReindexResult> {
    await this.vectorStore.initialize();
    const faqs = await this.faqRepo.findAll();

    if (faqs.length === 0) {
      this.logger.warn('No hay documentos FAQ en MySQL para indexar en la base vectorial.');
      return {
        indexedCount: 0,
        vectorDriver: this.vectorStore.driverName,
        embeddingProvider: this.embeddingProvider.providerName,
        embeddingModel: this.embeddingProvider.modelName,
        dimensions: this.embeddingProvider.dimensions,
        syncedAt: new Date().toISOString(),
      };
    }

    const textsToEmbed = faqs.map(
      (faq) =>
        `Categoría: ${faq.category}\nPregunta: ${faq.question}\nRespuesta: ${faq.answer}`
    );

    const vectors = await this.embeddingProvider.embedBatch(textsToEmbed);

    const records: VectorDocumentRecord[] = faqs.map((faq, idx) => ({
      id: faq.faqCode,
      faqCode: faq.faqCode,
      category: faq.category,
      question: faq.question,
      answer: faq.answer,
      text: textsToEmbed[idx] ?? `${faq.question} ${faq.answer}`,
      vector: vectors[idx] ?? [],
    }));

    await this.vectorStore.replaceAll(records);

    const syncedAt = new Date();
    await this.faqRepo.markAllVectorSynced(syncedAt);

    this.logger.info(
      {
        indexedCount: records.length,
        vectorDriver: this.vectorStore.driverName,
        embeddingProvider: this.embeddingProvider.providerName,
        dimensions: this.embeddingProvider.dimensions,
      },
      'Base de datos vectorial sincronizada con FAQs de MySQL'
    );

    return {
      indexedCount: records.length,
      vectorDriver: this.vectorStore.driverName,
      embeddingProvider: this.embeddingProvider.providerName,
      embeddingModel: this.embeddingProvider.modelName,
      dimensions: this.embeddingProvider.dimensions,
      syncedAt: syncedAt.toISOString(),
    };
  }
}
