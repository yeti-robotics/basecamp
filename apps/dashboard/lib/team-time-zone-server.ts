import { cache } from 'react';
import { apiFetch } from './api-server';

export const getTeamTimeZone = cache(async (): Promise<string> => {
  const response = await apiFetch('/api/access/time-zone');
  if (!response.ok) throw new Error('Team time zone unavailable');
  const { timeZone } = await response.json();
  if (!timeZone) throw new Error('Missing team time zone');
  return timeZone;
});
