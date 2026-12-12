import { Pool } from 'pg';

const guildId = process.argv[2];
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL explicitly.');
if (!guildId || !/^\d{17,20}$/.test(guildId))
  throw new Error('Usage: node scripts/set-discord-server.ts <serverId>');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
try {
  const result = await pool.query(
    'UPDATE admission_settings SET guild_id=$1 WHERE id=1 AND (guild_id IS NULL OR NOT EXISTS (SELECT 1 FROM "user"))',
    [guildId],
  );
  if (result.rowCount !== 1)
    throw new Error(
      'Cannot initialize server. Change an existing server in Administration → Discord.',
    );
} finally {
  await pool.end();
}
