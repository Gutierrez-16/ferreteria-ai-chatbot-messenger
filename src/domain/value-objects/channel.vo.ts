export type ChannelType = 'web' | 'messenger' | 'api';

export const VALID_CHANNELS: readonly ChannelType[] = ['web', 'messenger', 'api'] as const;

export function isChannelType(value: string): value is ChannelType {
  return (VALID_CHANNELS as readonly string[]).includes(value);
}
