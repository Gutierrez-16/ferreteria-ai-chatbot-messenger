import type { UpsertUserInput, UserProfile } from '../../../domain/entities/user.entity.js';
import type { ChannelType } from '../../../domain/value-objects/channel.vo.js';

export interface IUserRepository {
  findByExternalId(externalId: string, channel: ChannelType): Promise<UserProfile | null>;
  findById(id: number): Promise<UserProfile | null>;
  upsert(input: UpsertUserInput): Promise<UserProfile>;
  updateContactDetails(
    userId: number,
    details: { fullName: string; phone: string; address: string }
  ): Promise<UserProfile>;
}
