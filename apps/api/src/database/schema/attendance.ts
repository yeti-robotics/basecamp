import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { attendanceStatus, eventCategory, memberStatus } from './enums.js';
import { events } from './events.js';
import { seasons } from './seasons.js';

export const attendance = pgTable(
  'attendance',
  {
    id: serial('id').primaryKey(),
    user_id: text('user_id').references(() => user.id),
    event_id: integer('event_id').references(() => events.id),
    checked_in_at: timestamp('checked_in_at', { withTimezone: true }).notNull(),
    checked_out_at: timestamp('checked_out_at', { withTimezone: true }),
    automatic_credit: boolean('automatic_credit').notNull().default(false),
    // Duration-only outreach uses equal timestamps as a date marker.
    credited_seconds: integer('credited_seconds'),
    category: eventCategory('category').notNull(),
    // normal: recorded by sign-in; manual: added by a mentor; excused: mentor-credited absence.
    status: attendanceStatus('status').notNull().default('normal'),
  },
  (table) => [
    check(
      'attendance_duration_credit',
      sql`${table.credited_seconds} is null or
      (${table.credited_seconds} > 0 and ${table.category} = 'outreach' and ${table.status} = 'manual'
       and ${table.checked_out_at} is not null and ${table.checked_in_at} = ${table.checked_out_at})`,
    ),
    unique('attendance_id_event_user_unique').on(table.id, table.event_id, table.user_id),
  ],
);

export const attendanceAudit = pgTable(
  'attendance_audit',
  {
    id: serial('id').primaryKey(),
    attendance_id: integer('attendance_id')
      .notNull()
      .references(() => attendance.id),
    actor_user_id: text('actor_user_id').references(() => user.id),
    subject_user_id: text('subject_user_id').references(() => user.id),
    action: text('action').notNull(),
    before: jsonb('before'),
    after: jsonb('after'),
    reason: text('reason').notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('attendance_audit_attendance_id_idx').on(table.attendance_id)],
);

export const hour_requirements = pgTable(
  'hour_requirements',
  {
    id: serial('id').primaryKey(),
    season_id: integer('season_id')
      .references(() => seasons.id)
      .notNull(),
    status: memberStatus('status').notNull(),
    is_leader: boolean('is_leader').notNull(),
    category: eventCategory('category').notNull(),
    required_hours: integer('required_hours').notNull(),
  },
  (table) => [
    uniqueIndex('hour_requirements_season_status_leader_category_uidx').on(
      table.season_id,
      table.status,
      table.is_leader,
      table.category,
    ),
    check('hour_requirements_required_hours_nonnegative', sql`${table.required_hours} >= 0`),
  ],
);

export const absenceRequests = pgTable(
  'absence_requests',
  {
    id: serial('id').primaryKey(),
    user_id: text('user_id')
      .notNull()
      .references(() => user.id),
    event_id: integer('event_id')
      .notNull()
      .references(() => events.id),
    reason: text('reason').notNull(),
    requested_at: timestamp('requested_at', { withTimezone: true }).defaultNow().notNull(),
    decision: text('decision', { enum: ['approved', 'declined'] }),
    reviewed_by: text('reviewed_by').references(() => user.id),
    reviewed_at: timestamp('reviewed_at', { withTimezone: true }),
  },
  (table) => [
    unique('absence_requests_user_event_unique').on(table.user_id, table.event_id),
    check(
      'absence_requests_review_check',
      sql`(${table.decision} is null and ${table.reviewed_by} is null and ${table.reviewed_at} is null)
        or (${table.decision} is not null and ${table.decision} in ('approved', 'declined')
          and ${table.reviewed_by} is not null and ${table.reviewed_at} is not null)`,
    ),
  ],
);
