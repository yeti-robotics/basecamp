import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.js';

export const attendance_settings = pgTable(
  'attendance_settings',
  {
    id: integer('id').primaryKey().default(1),
    display_password_hash: text('display_password_hash').notNull(),
    totp_seed_ciphertext: text('totp_seed_ciphertext').notNull(),
    display_password_version: integer('display_password_version').notNull().default(1),
    updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updated_by: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
  },
  (table) => [check('attendance_settings_singleton_check', sql`${table.id} = 1`)],
);
