export interface IMessagingChannel {
  readonly channelName: string;
  sendTextMessage(recipientId: string, text: string): Promise<void>;
  sendSenderAction(recipientId: string, action: 'mark_seen' | 'typing_on' | 'typing_off'): Promise<void>;
}
