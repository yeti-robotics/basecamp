import { cp, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { nodeFileTrace } from '@vercel/nft';

// Run at the workspace root so pnpm links and their targets stay together.
const { fileList } = await nodeFileTrace([
  'apps/api/dist/src/main.js',
  'apps/api/scripts/migrate.ts',
  'apps/api/scripts/set-discord-server.ts',
  'apps/api/scripts/recover-admin.mjs',
  'apps/api/scripts/recover-discord-oauth.ts',
  // Recovery loads these via file URLs while the API is stopped.
  'apps/api/src/auth/discord-oauth-credentials.ts',
  'apps/api/src/common/settings-cipher.ts',
]);
for (const file of fileList) {
  const destination = join('runtime', file);
  await mkdir(dirname(destination), { recursive: true });
  await cp(file, destination, { verbatimSymlinks: true });
}
