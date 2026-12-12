import { apiFetch } from './api-server';
import { type BotStatus, safeBotStatus } from './bot-status';

export async function getBotStatus(): Promise<BotStatus | null> {
  try {
    const response = await apiFetch('/api/settings/bot');
    return response.ok ? safeBotStatus(await response.json()) : null;
  } catch {
    return null;
  }
}
