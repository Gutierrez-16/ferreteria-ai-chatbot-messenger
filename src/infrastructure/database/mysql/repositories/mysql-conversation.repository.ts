import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { IConversationRepository } from '../../../../application/ports/outbound/conversation-repository.port.js';
import type {
  ChatMessage,
  Conversation,
  CreateMessageInput,
  MessageRole,
} from '../../../../domain/entities/conversation.entity.js';
import { NotFoundError } from '../../../../domain/errors/domain-error.js';
import type { ChannelType } from '../../../../domain/value-objects/channel.vo.js';

interface ConversationRow extends RowDataPacket {
  id: number;
  user_id: number;
  channel: ChannelType;
  status: 'active' | 'closed';
  is_first_interaction: number;
  context_summary: string | null;
  last_message_at: Date;
  created_at: Date;
  updated_at: Date;
}

interface MessageRow extends RowDataPacket {
  id: number;
  conversation_id: number;
  external_message_id: string | null;
  role: MessageRole;
  content: string;
  tool_name: string | null;
  tool_payload: string | Record<string, unknown> | null;
  tokens_used: number;
  latency_ms: number;
  created_at: Date;
}

interface ConversationListRow extends ConversationRow {
  user_external_id: string;
  user_full_name: string | null;
  message_count: number;
  last_message_preview: string | null;
}

export class MySQLConversationRepository implements IConversationRepository {
  constructor(private readonly pool: Pool) {}

  async findOrCreateActive(userId: number, channel: ChannelType): Promise<Conversation> {
    const [rows] = await this.pool.execute<ConversationRow[]>(
      `SELECT id, user_id, channel, status, is_first_interaction, context_summary, last_message_at, created_at, updated_at
       FROM conversations
       WHERE user_id = ? AND channel = ? AND status = 'active'
       ORDER BY id DESC
       LIMIT 1`,
      [userId, channel]
    );

    if (rows[0]) {
      return this.mapConversation(rows[0]);
    }

    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO conversations (user_id, channel, status, is_first_interaction)
       VALUES (?, ?, 'active', 1)`,
      [userId, channel]
    );

    const created = await this.findById(Number(result.insertId));
    if (!created) {
      throw new NotFoundError('No se pudo crear la conversación.');
    }
    return created;
  }

  async findById(conversationId: number): Promise<Conversation | null> {
    const [rows] = await this.pool.execute<ConversationRow[]>(
      `SELECT id, user_id, channel, status, is_first_interaction, context_summary, last_message_at, created_at, updated_at
       FROM conversations
       WHERE id = ?
       LIMIT 1`,
      [conversationId]
    );
    return rows[0] ? this.mapConversation(rows[0]) : null;
  }

  async markFirstInteractionComplete(conversationId: number): Promise<void> {
    await this.pool.execute(
      `UPDATE conversations SET is_first_interaction = 0, last_message_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [conversationId]
    );
  }

  async hasExternalMessageId(externalMessageId: string): Promise<boolean> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT id FROM messages WHERE external_message_id = ? LIMIT 1`,
      [externalMessageId]
    );
    return rows.length > 0;
  }

  async saveMessage(input: CreateMessageInput): Promise<ChatMessage> {
    const payloadJson = input.toolPayload ? JSON.stringify(input.toolPayload) : null;
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO messages (
         conversation_id, external_message_id, role, content, tool_name, tool_payload, tokens_used, latency_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.conversationId,
        input.externalMessageId ?? null,
        input.role,
        input.content,
        input.toolName ?? null,
        payloadJson,
        input.tokensUsed ?? 0,
        input.latencyMs ?? 0,
      ]
    );

    await this.pool.execute(
      `UPDATE conversations SET last_message_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [input.conversationId]
    );

    const [rows] = await this.pool.execute<MessageRow[]>(
      `SELECT id, conversation_id, external_message_id, role, content, tool_name, tool_payload, tokens_used, latency_ms, created_at
       FROM messages
       WHERE id = ?
       LIMIT 1`,
      [result.insertId]
    );

    if (!rows[0]) {
      throw new NotFoundError('No se pudo recuperar el mensaje guardado.');
    }
    return this.mapMessage(rows[0]);
  }

  async getRecentMessages(conversationId: number, limit: number): Promise<ChatMessage[]> {
    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 100)) : 20;
    const [rows] = await this.pool.execute<MessageRow[]>(
      `SELECT id, conversation_id, external_message_id, role, content, tool_name, tool_payload, tokens_used, latency_ms, created_at
       FROM (
         SELECT id, conversation_id, external_message_id, role, content, tool_name, tool_payload, tokens_used, latency_ms, created_at
         FROM messages
         WHERE conversation_id = ?
         ORDER BY id DESC
         LIMIT ${safeLimit}
       ) AS recent
       ORDER BY id ASC`,
      [conversationId]
    );

    return rows.map((row) => this.mapMessage(row));
  }

  async listRecentConversations(limit = 20): Promise<
    Array<{
      conversation: Conversation;
      userExternalId: string;
      userName: string | null;
      messageCount: number;
      lastMessagePreview: string | null;
    }>
  > {
    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 100)) : 20;
    const [rows] = await this.pool.execute<ConversationListRow[]>(
      `SELECT
         c.id, c.user_id, c.channel, c.status, c.is_first_interaction,
         c.context_summary, c.last_message_at, c.created_at, c.updated_at,
         u.external_id AS user_external_id,
         u.full_name AS user_full_name,
         (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
         (SELECT m2.content FROM messages m2 WHERE m2.conversation_id = c.id ORDER BY m2.id DESC LIMIT 1) AS last_message_preview
       FROM conversations c
       INNER JOIN users u ON u.id = c.user_id
       WHERE c.status = 'active'
         AND EXISTS (SELECT 1 FROM messages m3 WHERE m3.conversation_id = c.id)
       ORDER BY c.last_message_at DESC
       LIMIT ${safeLimit}`
    );

    return rows.map((row) => ({
      conversation: this.mapConversation(row),
      userExternalId: row.user_external_id,
      userName: row.user_full_name,
      messageCount: Number(row.message_count),
      lastMessagePreview: row.last_message_preview,
    }));
  }

  async resetConversation(userId: number, channel: ChannelType): Promise<Conversation> {
    await this.pool.execute(
      `UPDATE conversations SET status = 'closed' WHERE user_id = ? AND channel = ? AND status = 'active'`,
      [userId, channel]
    );
    return this.findOrCreateActive(userId, channel);
  }

  private mapConversation(row: ConversationRow): Conversation {
    return {
      id: Number(row.id),
      userId: Number(row.user_id),
      channel: row.channel,
      status: row.status,
      isFirstInteraction: Boolean(row.is_first_interaction),
      contextSummary: row.context_summary,
      lastMessageAt: new Date(row.last_message_at),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  private mapMessage(row: MessageRow): ChatMessage {
    let parsedPayload: Record<string, unknown> | null = null;
    if (row.tool_payload) {
      if (typeof row.tool_payload === 'string') {
        try {
          parsedPayload = JSON.parse(row.tool_payload) as Record<string, unknown>;
        } catch {
          parsedPayload = null;
        }
      } else {
        parsedPayload = row.tool_payload;
      }
    }

    return {
      id: Number(row.id),
      conversationId: Number(row.conversation_id),
      externalMessageId: row.external_message_id,
      role: row.role,
      content: row.content,
      toolName: row.tool_name,
      toolPayload: parsedPayload,
      tokensUsed: Number(row.tokens_used),
      latencyMs: Number(row.latency_ms),
      createdAt: new Date(row.created_at),
    };
  }
}
