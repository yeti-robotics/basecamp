import { apiFetch } from './api-server';
import { integrationTokenPath, publicIntegrations } from './integration-tokens';

export async function getIntegrationSettings() {
  try {
    const response = await apiFetch(integrationTokenPath);
    if (response.status === 401 || response.status === 403) return { status: 'forbidden' as const };
    if (response.ok)
      return {
        status: 'ok' as const,
        data: publicIntegrations(await response.json()),
        updatedAt: Date.now(),
      };
  } catch {
    // Keep integration responses out of server logs.
  }
  return { status: 'unavailable' as const };
}
