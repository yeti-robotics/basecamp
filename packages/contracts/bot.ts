export type BotConnectionState = 'off' | 'connecting' | 'connected' | 'failed';

export interface BotStatus {
  desiredEnabled: boolean;
  tokenConfigured: boolean;
  connection: BotConnectionState;
  statusMessage: string;
  message?: string;
}

export const botStartupMessages = {
  developmentGuild:
    'Discord could not register commands in the development guild. Check DISCORD_DEVELOPMENT_GUILD_ID and the bot installation permissions.',
  registration: 'Discord could not register commands. Check the bot installation permissions.',
  token: 'Discord rejected the saved bot token. Replace it in Settings and retry.',
  rateLimit: 'Discord is rate limiting the bot. Wait a few minutes, then retry.',
  network: 'Discord could not be reached. Check the network and retry.',
  unknown: 'Discord bot connection failed. Check the token and configuration, then retry.',
} as const;
