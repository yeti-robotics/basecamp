import { adminClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

const client = createAuthClient({
  // Browser requests must use the dashboard's auth proxy, including its cookies.
  baseURL: typeof window === 'undefined' ? undefined : `${window.location.origin}/api/auth`,
  plugins: [adminClient()],
  fetchOptions: {
    credentials: 'include',
    cache: 'no-store',
  },
});

export const authClient: ReturnType<typeof createAuthClient> = client;

export async function switchAuthUser(userId?: string): Promise<{ message?: string } | null> {
  const { error } =
    userId === undefined
      ? await client.admin.stopImpersonating()
      : await client.admin.impersonateUser({ userId });
  return error;
}
