export type BotConnectionState = 'off' | 'connecting' | 'connected' | 'failed';

export interface BotStatus {
  desiredEnabled: boolean;
  tokenConfigured: boolean;
  connection: BotConnectionState;
  statusMessage: string;
  message?: string;
}
