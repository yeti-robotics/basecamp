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

export const attendanceCreditRules = pgTable(
  'attendance_credit_rules',
  {
    id: integer('id').primaryKey().default(1),
    staleMinutes: integer('stale_minutes').notNull(),
    creditMinutes: integer('credit_minutes').notNull(),
    meetingPercent: integer('meeting_percent'),
    updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('attendance_credit_percent', sql`${table.meetingPercent} between 1 and 100`),
    check('attendance_credit_singleton', sql`${table.id} = 1`),
    check(
      'attendance_credit_range',
      sql`${table.staleMinutes} between 1 and 1440 and ${table.creditMinutes} between 1 and ${table.staleMinutes}`,
    ),
  ],
);
