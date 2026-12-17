import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { IUserRepository } from '../../../../application/ports/outbound/user-repository.port.js';
import type { UpsertUserInput, UserProfile } from '../../../../domain/entities/user.entity.js';
import { NotFoundError } from '../../../../domain/errors/domain-error.js';
import type { ChannelType } from '../../../../domain/value-objects/channel.vo.js';

interface UserRow extends RowDataPacket {
  id: number;
  external_id: string;
  channel: ChannelType;
  full_name: string | null;
  phone: string | null;
  address: string | null;
  created_at: Date;
  updated_at: Date;
}

export class MySQLUserRepository implements IUserRepository {
  constructor(private readonly pool: Pool) {}

  async findByExternalId(externalId: string, channel: ChannelType): Promise<UserProfile | null> {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id, external_id, channel, full_name, phone, address, created_at, updated_at
       FROM users
       WHERE channel = ? AND external_id = ?
       LIMIT 1`,
      [channel, externalId]
    );
    const first = rows[0];
    return first ? this.mapRow(first) : null;
  }

  async findById(id: number): Promise<UserProfile | null> {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT id, external_id, channel, full_name, phone, address, created_at, updated_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [id]
    );
    const first = rows[0];
    return first ? this.mapRow(first) : null;
  }

  async upsert(input: UpsertUserInput): Promise<UserProfile> {
    const existing = await this.findByExternalId(input.externalId, input.channel);
    if (existing) {
      if (input.fullName || input.phone || input.address) {
        await this.pool.execute(
          `UPDATE users
           SET full_name = COALESCE(?, full_name),
               phone = COALESCE(?, phone),
               address = COALESCE(?, address)
           WHERE id = ?`,
          [input.fullName ?? null, input.phone ?? null, input.address ?? null, existing.id]
        );
        const refreshed = await this.findById(existing.id);
        if (refreshed) return refreshed;
      }
      return existing;
    }

    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO users (external_id, channel, full_name, phone, address)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         id = LAST_INSERT_ID(id),
         full_name = COALESCE(VALUES(full_name), full_name),
         phone = COALESCE(VALUES(phone), phone),
         address = COALESCE(VALUES(address), address)`,
      [
        input.externalId,
        input.channel,
        input.fullName ?? null,
        input.phone ?? null,
        input.address ?? null,
      ]
    );

    const created = await this.findById(Number(result.insertId));
    if (!created) {
      throw new NotFoundError('No se pudo recuperar el usuario recién registrado.');
    }
    return created;
  }

  async updateContactDetails(
    userId: number,
    details: { fullName: string; phone: string; address: string }
  ): Promise<UserProfile> {
    await this.pool.execute(
      `UPDATE users
       SET full_name = ?, phone = ?, address = ?
       WHERE id = ?`,
      [details.fullName, details.phone, details.address, userId]
    );

    const updated = await this.findById(userId);
    if (!updated) {
      throw new NotFoundError(`Usuario ${userId} no encontrado.`);
    }
    return updated;
  }

  private mapRow(row: UserRow): UserProfile {
    return {
      id: Number(row.id),
      externalId: row.external_id,
      channel: row.channel,
      fullName: row.full_name,
      phone: row.phone,
      address: row.address,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }
}
