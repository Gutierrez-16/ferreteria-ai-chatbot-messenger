import type { Request, Response } from 'express';
import { z } from 'zod';
import type { IEmbeddingProvider } from '../../../application/ports/outbound/embedding-provider.port.js';
import type { IFaqRepository } from '../../../application/ports/outbound/faq-repository.port.js';
import type { IVectorStore } from '../../../application/ports/outbound/vector-store.port.js';
import type { IndexKnowledgeBaseUseCase } from '../../../application/use-cases/index-knowledge-base.use-case.js';
import type { SearchKnowledgeBaseUseCase } from '../../../application/use-cases/search-knowledge-base.use-case.js';
import { FAQ_SEED } from '../../../domain/constants/faq-seed.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../../domain/errors/domain-error.js';
import { ConfigSingleton } from '../../config/env.config.js';

const CORE_FAQ_CODES = new Set<string>(FAQ_SEED.map((f) => f.faqCode));

export const SemanticSearchSchema = z.object({
  query: z.string().trim().min(2, { error: 'La consulta debe tener al menos 2 caracteres' }).max(500),
  topK: z.number().int().min(1).max(10).default(4),
  minSimilarity: z.number().min(0).max(1).optional(),
});

export const CreateFaqSchema = z.object({
  category: z.enum(['productos', 'servicios', 'horarios']).default('servicios'),
  question: z.string().trim().min(5, { error: 'La pregunta debe tener al menos 5 caracteres' }).max(300),
  answer: z.string().trim().min(2, { error: 'La respuesta es obligatoria' }).max(2000),
});

export class KnowledgeController {
  constructor(
    private readonly faqRepo: IFaqRepository,
    private readonly vectorStore: IVectorStore,
    private readonly embeddingProvider: IEmbeddingProvider,
    private readonly searchUseCase: SearchKnowledgeBaseUseCase,
    private readonly indexUseCase: IndexKnowledgeBaseUseCase
  ) {}

  listFaqsAndStats = async (_req: Request, res: Response): Promise<void> => {
    const isProd = ConfigSingleton.getInstance().NODE_ENV === 'production';
    const [faqs, vectorStats] = await Promise.all([
      this.faqRepo.findAll(),
      this.vectorStore.getStats(),
    ]);

    const { dataDir, ...safeVectorStats } = vectorStats;
    res.status(200).json({
      status: 'ok',
      data: {
        faqs,
        vectorStats: {
          ...safeVectorStats,
          ...(isProd ? {} : { dataDir }),
          embeddingProvider: this.embeddingProvider.providerName,
          embeddingModel: this.embeddingProvider.modelName,
        },
      },
    });
  };

  createFaq = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof CreateFaqSchema>;
    const created = await this.faqRepo.create(body);
    const indexed = await this.indexUseCase.execute();

    res.status(201).json({
      status: 'ok',
      data: {
        faq: created,
        vectorIndex: indexed,
      },
    });
  };

  deleteFaq = async (req: Request, res: Response): Promise<void> => {
    const faqId = Number(req.params.id);
    if (!Number.isInteger(faqId) || faqId <= 0) {
      throw new ValidationError('ID de FAQ inválido.');
    }

    const allFaqs = await this.faqRepo.findAll();
    const target = allFaqs.find((f) => f.id === faqId);
    if (!target) {
      throw new NotFoundError(`Documento FAQ ${faqId} no encontrado.`);
    }
    if (CORE_FAQ_CODES.has(target.faqCode)) {
      throw new ForbiddenError('Las 11 preguntas frecuentes base del catálogo no se pueden eliminar.');
    }

    const deleted = await this.faqRepo.deleteById(faqId);
    if (!deleted) {
      throw new NotFoundError(`Documento FAQ ${faqId} no encontrado.`);
    }

    const indexed = await this.indexUseCase.execute();
    res.status(200).json({
      status: 'ok',
      data: {
        deletedId: faqId,
        vectorIndex: indexed,
      },
    });
  };

  searchSemantic = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as z.infer<typeof SemanticSearchSchema>;
    const result = await this.searchUseCase.execute(body.query, body.topK, body.minSimilarity);

    res.status(200).json({
      status: 'ok',
      data: result,
    });
  };

  reindex = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.indexUseCase.execute();
    res.status(200).json({
      status: 'ok',
      data: result,
    });
  };
}
