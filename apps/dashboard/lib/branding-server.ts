import 'server-only';
import type { Branding } from '@repo/contracts/branding';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { fetchWithCookie } from './api-server';
import { defaults, type Mode } from './branding';

export const getMode = async (): Promise<Mode> =>
  (await cookies()).get('basecamp-mode')?.value === 'light' ? 'light' : 'dark';

// Also needed before sign-in. Never forward session cookies to this public read.
export const getBranding = cache(async (): Promise<Branding | null> => {
  try {
    const response = await fetchWithCookie('/api/access/branding', '', {
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    return (await response.json()).branding ?? defaults;
  } catch {
    return null;
  }
});
