import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { eventHourCategory, eventStatus, eventType } from './enums.js';
import { outreachPrograms, outreachSchedules } from './programs.js';
import { seasons } from './seasons.js';

export const events = pgTable(
  'events',
  {
    id: serial('id').primaryKey(),
    season_id: integer('season_id')
      .notNull()
      .references(() => seasons.id),
    name: text('name').notNull(),
    description: text('description'),
    location: text('location').notNull(),
    time_zone: text('time_zone'),
    starts_at: timestamp('starts_at', { withTimezone: true }).notNull(),
    ends_at: timestamp('ends_at', { withTimezone: true }).notNull(),
    event_type: eventType('event_type').notNull(),
    hour_category: eventHourCategory('hour_category').notNull(),
    status: eventStatus('status').notNull().default('scheduled'),
    created_by: text('created_by').references(() => user.id),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    outreach_program_id: integer('outreach_program_id').references(() => outreachPrograms.id),
    outreach_schedule_id: integer('outreach_schedule_id'),
    original_starts_at: timestamp('original_starts_at', { withTimezone: true }),
    is_schedule_override: boolean('is_schedule_override').notNull().default(false),
    people_reached: integer('people_reached'),
    impact_notes: text('impact_notes'),
    held_at: timestamp('held_at', { withTimezone: true }),
    outreach_capacity: integer('outreach_capacity'),
    registration_closes_at: timestamp('registration_closes_at', { withTimezone: true }),
    supervisor_user_id: text('supervisor_user_id').references(() => user.id),
  },
  (table) => [
    check(
      'standalone_outreach_reach',
      sql`${table.people_reached} IS NULL OR
      (${table.people_reached} >= 0 AND ${table.outreach_capacity} IS NOT NULL AND ${table.outreach_program_id} IS NULL)`,
    ),
    foreignKey({
      name: 'event_outreach_schedule_scope_fk',
      columns: [table.outreach_schedule_id, table.outreach_program_id, table.season_id],
      foreignColumns: [
        outreachSchedules.id,
        outreachSchedules.program_id,
        outreachSchedules.season_id,
      ],
    }),
    unique('outreach_occurrence').on(table.outreach_schedule_id, table.original_starts_at),
    check(
      'outreach_event_scope',
      sql`(${table.outreach_program_id} IS NULL OR ${table.outreach_capacity} IS NOT NULL) AND
      (${table.outreach_schedule_id} IS NULL OR (${table.outreach_program_id} IS NOT NULL AND ${table.original_starts_at} IS NOT NULL))`,
    ),
    check(
      'events_outreach_settings',
      sql`
    (${table.outreach_capacity} IS NULL AND ${table.registration_closes_at} IS NULL AND ${table.supervisor_user_id} IS NULL)
    OR (${table.outreach_capacity} IS NOT NULL AND ${table.outreach_capacity} > 0
      AND ${table.registration_closes_at} IS NOT NULL AND ${table.registration_closes_at} <= ${table.starts_at}
      AND ${table.event_type} = 'outreach'
      AND ${table.hour_category} = 'outreach')
  `,
    ),
  ],
);
