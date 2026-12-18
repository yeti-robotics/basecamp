import type { AttendanceSnapshot, Mark } from '@repo/contracts/outreach';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { attendance } from './attendance.js';
import { user } from './auth.js';
import { events } from './events.js';
import { integrations } from './integrations.js';
import { outreachProgramMemberships } from './programs.js';

export const outreachRegistrations = pgTable(
  'outreach_registrations',
  {
    event_id: integer('event_id')
      .notNull()
      .references(() => events.id),
    user_id: text('user_id')
      .notNull()
      .references(() => user.id),
    registered_at: timestamp('registered_at', { withTimezone: true }).defaultNow().notNull(),
    withdrawn_at: timestamp('withdrawn_at', { withTimezone: true }),
    membership_id: integer('membership_id'),
    registration_source: text('registration_source').default('individual').notNull(),
    attendance_outcome: text('attendance_outcome').$type<NonNullable<Mark['outcome']>>(),
    marked_by: text('marked_by').references(() => user.id),
    marked_at: timestamp('marked_at', { withTimezone: true }),
    attendance_note: text('attendance_note'),
    attendance_id: integer('attendance_id').unique(),
  },
  (table) => [
    foreignKey({
      name: 'registration_member_identity_fk',
      columns: [table.membership_id, table.user_id],
      foreignColumns: [outreachProgramMemberships.id, outreachProgramMemberships.user_id],
    }),
    check('outreach_outcome', sql`${table.attendance_outcome} IN ('present','absent','excused')`),
    primaryKey({ columns: [table.event_id, table.user_id] }),
    foreignKey({
      name: 'outreach_registrations_attendance_event_user_fk',
      columns: [table.attendance_id, table.event_id, table.user_id],
      foreignColumns: [attendance.id, attendance.event_id, attendance.user_id],
    }),
    index('outreach_registrations_user_id_idx').on(table.user_id),
  ],
);

export const outreachAttendanceAudit = pgTable('outreach_attendance_audit', {
  id: serial('id').primaryKey(),
  event_id: integer('event_id')
    .notNull()
    .references(() => events.id),
  user_id: text('user_id')
    .notNull()
    .references(() => user.id),
  integration_id: integer('integration_id').references(() => integrations.id),
  actor_user_id: text('actor_user_id').references(() => user.id),
  before: jsonb('before').$type<AttendanceSnapshot>(),
  after: jsonb('after').$type<AttendanceSnapshot>(),
  reason: text('reason').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const outreachSwaps = pgTable(
  'outreach_swaps',
  {
    id: serial('id').primaryKey(),
    event_id: integer('event_id')
      .notNull()
      .references(() => events.id),
    outgoing_user_id: text('outgoing_user_id')
      .notNull()
      .references(() => user.id),
    incoming_user_id: text('incoming_user_id')
      .notNull()
      .references(() => user.id),
    requested_at: timestamp('requested_at', { withTimezone: true }).notNull(),
    resolved_at: timestamp('resolved_at', { withTimezone: true }),
    status: text('status', { enum: ['pending', 'accepted', 'declined', 'cancelled', 'expired'] })
      .notNull()
      .default('pending'),
  },
  (table) => [
    check(
      'outreach_swap_distinct_users',
      sql`${table.outgoing_user_id} <> ${table.incoming_user_id}`,
    ),
    check(
      'outreach_swap_resolution',
      sql`(${table.status} = 'pending' AND ${table.resolved_at} IS NULL)
        OR (${table.status} IN ('accepted', 'declined', 'cancelled', 'expired') AND ${table.resolved_at} IS NOT NULL)`,
    ),
    uniqueIndex('outreach_swap_pending_outgoing_idx')
      .on(table.outgoing_user_id, table.event_id)
      .where(sql`${table.status} = 'pending'`),
    index('outreach_swap_outgoing_idx').on(table.outgoing_user_id),
    index('outreach_swap_incoming_idx').on(table.incoming_user_id, table.event_id),
  ],
);
