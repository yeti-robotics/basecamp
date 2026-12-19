import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export type GoogleSyncRequest = 'all' | 'daily' | number;

// One installation serves one team. A pending request survives an API restart.
export const googleSettings = pgTable(
  'google_settings',
  {
    id: integer('id').primaryKey().default(1),
    email: text('email').notNull(),
    ciphertext: text('ciphertext').notNull(),
    spreadsheetId: text('spreadsheet_id').notNull(),
    enabled: boolean('enabled').notNull(),
    pending: jsonb('pending').$type<GoogleSyncRequest>(),
    lastAttemptDay: date('last_attempt_day'),
    lastCoverageDay: date('last_coverage_day'),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    recordCount: integer('record_count'),
    error: text('error'),
  },
  (table) => [check('google_settings_singleton', sql`${table.id} = 1`)],
);
