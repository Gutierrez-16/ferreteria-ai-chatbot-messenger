import type { ChannelType } from '../value-objects/channel.vo.js';

export interface UserProfile {
  readonly id: number;
  readonly externalId: string;
  readonly channel: ChannelType;
  readonly fullName: string | null;
  readonly phone: string | null;
  readonly address: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface UpsertUserInput {
  readonly externalId: string;
  readonly channel: ChannelType;
  readonly fullName?: string | null;
  readonly phone?: string | null;
  readonly address?: string | null;
}
