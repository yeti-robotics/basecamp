import { readOptional } from './api-server';
import { type BotStatus, safeBotStatus } from './bot-status';

export async function getBotStatus(): Promise<BotStatus | null> {
  return safeBotStatus(await readOptional('/api/settings/bot'));
}
