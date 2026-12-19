import { apiFetch } from './api-server';
import { googlePath, publicGoogleStatus } from './google-status';

export async function getGoogleSettings() {
  try {
    const response = await apiFetch(googlePath);
    if (response.status === 401 || response.status === 403) return { status: 'forbidden' as const };
    if (response.ok)
      return {
        status: 'ok' as const,
        data: publicGoogleStatus(await response.json()),
        updatedAt: Date.now(),
      };
  } catch {
    // Never log a credential-bearing provider response.
  }
  return { status: 'unavailable' as const };
}
