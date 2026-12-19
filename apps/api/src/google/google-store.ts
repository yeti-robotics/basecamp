import { desc, sql } from 'drizzle-orm';
import type { AppDatabase } from '../database/database.service.js';
import type { googleSettings } from '../database/schema/google.js';
import { seasons } from '../database/schema/seasons.js';
import { readTeamTimeZone } from '../database/team-time-zone.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';

export type Settings = typeof googleSettings.$inferSelect;
export type Transaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

export async function calendar(db: Pick<AppDatabase, 'select'>) {
  const zone = await readTeamTimeZone(db);
  const now = new Date();
  const today = localDateInTimeZone(now, zone);
  const list = await db.select().from(seasons).orderBy(desc(seasons.starts_on));
  return { today, zone, list };
}

// Serialize publishers and configuration changes across API replicas. Never
// take the team authorization lock during a call to Google.
export async function tryLock(tx: Transaction) {
  const result = await tx.execute<{ locked: boolean }>(
    sql`select pg_try_advisory_xact_lock(hashtext('basecamp-google-export')) as locked`,
  );
  return result.rows[0].locked;
}
