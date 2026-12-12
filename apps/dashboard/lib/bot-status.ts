export type BotStatus = {
  desiredEnabled: boolean;
  tokenConfigured: boolean;
  connection: 'off' | 'connecting' | 'connected' | 'failed';
  statusMessage: string;
};

export function safeBotStatus(value: unknown): BotStatus | null {
  if (typeof value !== 'object' || value === null) return null;
  const status = value as Record<string, unknown>;
  if (
    typeof status.desiredEnabled !== 'boolean' ||
    typeof status.tokenConfigured !== 'boolean' ||
    typeof status.statusMessage !== 'string' ||
    !status.statusMessage.trim() ||
    typeof status.connection !== 'string' ||
    !['off', 'connecting', 'connected', 'failed'].includes(status.connection)
  ) {
    return null;
  }
  return {
    desiredEnabled: status.desiredEnabled,
    tokenConfigured: status.tokenConfigured,
    connection: status.connection as BotStatus['connection'],
    statusMessage: status.statusMessage,
  };
}
