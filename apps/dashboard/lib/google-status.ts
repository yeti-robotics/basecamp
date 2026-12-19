import type { GoogleStatus } from '@repo/contracts/google';

export const googlePath = '/api/integrations/google';

// Only public settings may enter the server component payload or the browser query cache.
export function publicGoogleStatus(status: GoogleStatus): GoogleStatus {
  const { email, spreadsheetUrl, enabled, lastSuccessAt, recordCount, error, syncing, seasons } =
    status;
  return {
    email,
    spreadsheetUrl,
    enabled,
    lastSuccessAt,
    recordCount,
    error,
    syncing,
    seasons: seasons.map(({ id, name, current }) => ({ id, name, current })),
  };
}
