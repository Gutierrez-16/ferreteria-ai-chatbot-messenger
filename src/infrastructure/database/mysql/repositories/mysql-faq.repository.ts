import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type {
  CreateFaqInput,
  IFaqRepository,
} from '../../../../application/ports/outbound/faq-repository.port.js';
import type { FaqDocument } from '../../../../domain/entities/faq.entity.js';
import { NotFoundError } from '../../../../domain/errors/domain-error.js';

interface FaqRow extends RowDataPacket {
  id: number;
  faq_code: string;
  category: 'productos' | 'servicios' | 'horarios';
  question: string;
  answer: string;
  vector_synced_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export class MySQLFaqRepository implements IFaqRepository {
  constructor(private readonly pool: Pool) {}

  async findAll(): Promise<FaqDocument[]> {
    const [rows] = await this.pool.execute<FaqRow[]>(
      `SELECT id, faq_code, category, question, answer, vector_synced_at, created_at, updated_at
       FROM faq_documents
       ORDER BY id ASC`
    );
    return rows.map((row) => this.mapRow(row));
  }

  async create(input: CreateFaqInput): Promise<FaqDocument> {
    const [existing] = await this.pool.execute<RowDataPacket[]>(
      `SELECT faq_code FROM faq_documents`
    );
    let maxNum = 11;
    for (const row of existing) {
      const match = String(row.faq_code ?? '').match(/^FAQ-(\d+)$/i);
      if (match?.[1]) {
        const parsed = Number.parseInt(match[1], 10);
        if (parsed > maxNum) maxNum = parsed;
      }
    }
    const nextCode = `FAQ-${String(maxNum + 1).padStart(2, '0')}`;

    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO faq_documents (faq_code, category, question, answer)
       VALUES (?, ?, ?, ?)`,
      [nextCode, input.category, input.question.trim(), input.answer.trim()]
    );

    const [rows] = await this.pool.execute<FaqRow[]>(
      `SELECT id, faq_code, category, question, answer, vector_synced_at, created_at, updated_at
       FROM faq_documents
       WHERE id = ?
       LIMIT 1`,
      [result.insertId]
    );
    if (!rows[0]) {
      throw new NotFoundError('No se pudo recuperar el documento FAQ creado.');
    }
    return this.mapRow(rows[0]);
  }

  async deleteById(id: number): Promise<boolean> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `DELETE FROM faq_documents WHERE id = ?`,
      [id]
    );
    return result.affectedRows > 0;
  }

  async markAllVectorSynced(syncedAt: Date): Promise<void> {
    await this.pool.execute(`UPDATE faq_documents SET vector_synced_at = ?`, [syncedAt]);
  }

  private mapRow(row: FaqRow): FaqDocument {
    return {
      id: Number(row.id),
      faqCode: row.faq_code,
      category: row.category,
      question: row.question,
      answer: row.answer,
      vectorSyncedAt: row.vector_synced_at ? new Date(row.vector_synced_at) : null,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }
}
