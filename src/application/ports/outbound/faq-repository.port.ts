import type { FaqDocument } from '../../../domain/entities/faq.entity.js';

export interface CreateFaqInput {
  readonly category: 'productos' | 'servicios' | 'horarios';
  readonly question: string;
  readonly answer: string;
}

export interface IFaqRepository {
  findAll(): Promise<FaqDocument[]>;
  create(input: CreateFaqInput): Promise<FaqDocument>;
  deleteById(id: number): Promise<boolean>;
  markAllVectorSynced(syncedAt: Date): Promise<void>;
}
