'use client';

import { authClient } from '@/lib/auth-client';

// Better Auth rechecks the current browser session and POSTs only if still due.
// Never pass the server's session object or cookies into client props.
export function SessionRenewal() {
  authClient.useSession();
  return null;
}
