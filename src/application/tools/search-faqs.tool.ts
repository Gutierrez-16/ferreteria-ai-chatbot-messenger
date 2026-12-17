import type { SearchKnowledgeBaseUseCase } from '../use-cases/search-knowledge-base.use-case.js';
import type { IChatbotTool, ToolExecutionResult } from './tool.interface.js';

export class SearchFaqsTool implements IChatbotTool {
  readonly definition = {
    name: 'search_knowledge_base',
    description:
      'Busca en la base de datos vectorial (RAG) información oficial de preguntas frecuentes sobre productos (fierro corrugado, cemento, pintura látex, herramientas básicas, foco LED), servicios (requisitos de pedido, entrega a domicilio, métodos de pago) y horarios de atención.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Consulta en lenguaje natural para buscar en las preguntas frecuentes.',
        },
        top_k: {
          type: 'integer',
          description: 'Número máximo de resultados relevantes a recuperar (1 a 5).',
          minimum: 1,
          maximum: 5,
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  };

  constructor(
    private readonly searchKnowledgeBase: SearchKnowledgeBaseUseCase,
    private readonly defaultTopK = 4
  ) {}

  async execute(args: Record<string, unknown>): Promise<ToolExecutionResult> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const rawTopK =
      typeof args.top_k === 'number' && Number.isFinite(args.top_k)
        ? Math.trunc(args.top_k)
        : this.defaultTopK;
    const topK = Math.min(Math.max(rawTopK, 1), 5);

    if (!query) {
      return {
        output: { found: false, matches: [], message: 'Consulta vacía.' },
        summary: 'Consulta FAQ vacía',
      };
    }

    const result = await this.searchKnowledgeBase.execute(query, topK);

    return {
      output: {
        found: result.matches.length > 0,
        vectorDriver: result.vectorDriver,
        matches: result.matches.map((m) => ({
          faqCode: m.faqCode,
          category: m.category,
          question: m.question,
          answer: m.answer,
          similarity: Number(m.score.toFixed(4)),
        })),
      },
      summary:
        result.matches.length > 0
          ? `${result.matches.length} FAQ(s) relevantes (top score: ${result.matches[0]?.score.toFixed(2)})`
          : 'Sin coincidencias suficientes en base vectorial',
    };
  }
}
