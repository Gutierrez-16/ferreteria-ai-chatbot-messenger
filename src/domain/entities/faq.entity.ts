export interface FaqDocument {
  readonly id: number;
  readonly faqCode: string;
  readonly category: 'productos' | 'servicios' | 'horarios';
  readonly question: string;
  readonly answer: string;
  readonly vectorSyncedAt: Date | null;
  readonly createdAt?: Date;
  readonly updatedAt?: Date;
}

export interface VectorDocumentRecord {
  readonly id: string;
  readonly faqCode: string;
  readonly category: string;
  readonly question: string;
  readonly answer: string;
  readonly text: string;
  readonly vector: readonly number[];
}

export interface VectorSearchMatch {
  readonly id: string;
  readonly faqCode: string;
  readonly category: string;
  readonly question: string;
  readonly answer: string;
  readonly score: number;
}
