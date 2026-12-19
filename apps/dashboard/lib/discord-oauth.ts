import type { DiscordOAuthSettings } from '@repo/contracts/admission';
import { readOptional } from './api-server';

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{17,20}$/.test(value);
}

export async function getDiscordOAuthSettings(): Promise<DiscordOAuthSettings | null> {
  const result = await readOptional<Record<string, unknown>>('/api/access/admission/oauth');
  if (!result) return null;
  const { clientId, pendingClientId, loadedClientId, pendingLoaded, activeLoaded } = result;
  if (
    !validId(clientId) ||
    (pendingClientId !== null && !validId(pendingClientId)) ||
    !validId(loadedClientId) ||
    typeof activeLoaded !== 'boolean' ||
    typeof pendingLoaded !== 'boolean'
  )
    return null;
  // Only non-secret status fields may cross the Server Component boundary.
  return { clientId, pendingClientId, loadedClientId, pendingLoaded, activeLoaded };
}
