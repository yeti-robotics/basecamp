import { Client } from 'pg';

// Use the source directly so recovery works before building or starting the API.
const { SettingsCipher }: typeof import('../src/common/settings-cipher.js') = await import(
  new URL('../src/common/settings-cipher.ts', import.meta.url).href
);
const { credentials }: typeof import('../src/auth/discord-oauth-credentials.js') = await import(
  new URL('../src/auth/discord-oauth-credentials.ts', import.meta.url).href
);

const [action, clientId, ...extra] = process.argv.slice(2);
const connectionString = process.env.DATABASE_URL?.trim();
if (!connectionString || !/^postgres(?:ql)?:\/\//.test(connectionString)) {
  throw new Error('Export the target DATABASE_URL explicitly before recovery.');
}
if (
  extra.length ||
  !((action === 'discard-pending' && !clientId) || (action === 'set' && clientId))
) {
  throw new Error('Usage: node scripts/recover-discord-oauth.ts set <clientId> | discard-pending');
}

async function readEncryptedPair() {
  if (process.stdin.isTTY) throw new Error('Pipe a Discord client secret to standard input.');
  let raw = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    raw += chunk;
    if (raw.length > 514) throw new Error('Invalid Discord client secret.');
  }
  const parsed = credentials.safeParse({ clientId, clientSecret: raw.replace(/\r?\n$/, '') });
  if (!parsed.success) throw new Error('Invalid Discord client ID or secret.');
  const cipher = new SettingsCipher(process.env.BOT_SETTINGS_ENCRYPTION_KEY, 'oauth');
  return cipher.encrypt(JSON.stringify(parsed.data));
}

const encrypted = action === 'set' ? await readEncryptedPair() : null;
const client = new Client({ connectionString });
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('basecamp-roster-admins'))");
  const result = encrypted
    ? await client.query(
        `INSERT INTO discord_oauth_settings (id, active_ciphertext) VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET active_ciphertext = EXCLUDED.active_ciphertext, pending_ciphertext = NULL`,
        [encrypted],
      )
    : await client.query(
        'UPDATE discord_oauth_settings SET pending_ciphertext = NULL WHERE id = 1 AND pending_ciphertext IS NOT NULL',
      );
  if (!result.rowCount) {
    await client.query('ROLLBACK');
    console.log('No pending credentials to discard.');
  } else {
    await client.query('DELETE FROM session');
    await client.query(
      'INSERT INTO discord_oauth_recovery_audit (action, client_id) VALUES ($1, $2)',
      [action, clientId ?? null],
    );
    await client.query('COMMIT');
    console.log('Saved Discord OAuth settings and revoked existing sessions. Restart the API.');
  }
} catch {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Discord OAuth recovery failed. Check the database connection and migrations.');
  process.exitCode = 1;
} finally {
  await client.end();
}
