import { headers } from 'next/headers';
import { cache } from 'react';
import { fetchWithCookie } from './api-server';

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
};

export type AuthSession = {
  user: SessionUser;
  canImpersonate?: boolean;
  needsRefresh?: boolean;
  session: {
    id: string;
    expiresAt: string;
    impersonatedBy?: string | null;
  };
};

const retryDelaysMs = [200, 400, 800, 1_600];
const transientStatuses = new Set([500, 502, 503, 504]);

class SessionResponseError extends Error {
  constructor(readonly status: number) {
    super(`Session check failed (${status})`);
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadSession(): Promise<AuthSession | null> {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get('cookie');

  if (!cookie) {
    return null;
  }

  // Forward only the chain. The API decides which peers it trusts.
  const forwardedFor = requestHeaders.get('x-forwarded-for');
  const attempts = retryDelaysMs.length + 1;
  // The render shares this loader. Bypass Next.js fetch memoization so retries reach the API.
  const { signal } = new AbortController();
  let lastFailure: unknown;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const delayMs = retryDelaysMs[attempt - 1];
    if (delayMs !== undefined) await sleep(delayMs);
    try {
      const response = await fetchWithCookie('/api/auth/get-session', cookie, {
        signal,
        headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : undefined,
      });
      if (response.ok) return (await response.json()) as AuthSession | null;

      const failure = new SessionResponseError(response.status);
      if (!transientStatuses.has(failure.status)) throw failure;
      lastFailure = failure;
    } catch (error) {
      if (error instanceof SessionResponseError && !transientStatuses.has(error.status)) {
        throw error;
      }
      lastFailure = error;
    }
  }

  console.error('Session check failed because the API was unavailable');
  throw new Error('Session check failed because the API was unavailable', { cause: lastFailure });
}

export const getSession = cache(loadSession);
