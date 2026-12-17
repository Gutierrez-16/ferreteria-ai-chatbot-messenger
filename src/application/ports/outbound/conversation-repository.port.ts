import type {
  ChatMessage,
  Conversation,
  CreateMessageInput,
} from '../../../domain/entities/conversation.entity.js';
import type { ChannelType } from '../../../domain/value-objects/channel.vo.js';

export interface IConversationRepository {
  findOrCreateActive(userId: number, channel: ChannelType): Promise<Conversation>;
  findById(conversationId: number): Promise<Conversation | null>;
  markFirstInteractionComplete(conversationId: number): Promise<void>;
  hasExternalMessageId(externalMessageId: string): Promise<boolean>;
  saveMessage(input: CreateMessageInput): Promise<ChatMessage>;
  getRecentMessages(conversationId: number, limit: number): Promise<ChatMessage[]>;
  listRecentConversations(limit?: number): Promise<
    Array<{
      conversation: Conversation;
      userExternalId: string;
      userName: string | null;
      messageCount: number;
      lastMessagePreview: string | null;
    }>
  >;
  resetConversation(userId: number, channel: ChannelType): Promise<Conversation>;
}
