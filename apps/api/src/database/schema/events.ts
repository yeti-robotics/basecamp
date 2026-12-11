import { sql } from 'drizzle-orm';
import { check, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { eventHourCategory, eventStatus, eventType } from './enums.js';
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
    starts_at: timestamp('starts_at').notNull(),
    ends_at: timestamp('ends_at').notNull(),
    event_type: eventType('event_type').notNull(),
    hour_category: eventHourCategory('hour_category').notNull(),
    status: eventStatus('status').notNull().default('scheduled'),
    created_by: text('created_by').references(() => user.id),
    created_at: timestamp('created_at').defaultNow().notNull(),
    updated_at: timestamp('updated_at').defaultNow().notNull(),
    outreach_capacity: integer('outreach_capacity'),
    registration_closes_at: timestamp('registration_closes_at'),
    supervisor_user_id: text('supervisor_user_id').references(() => user.id),
  },
  (table) => [
    check(
      'events_outreach_settings',
      sql`
    (${table.outreach_capacity} IS NULL AND ${table.registration_closes_at} IS NULL AND ${table.supervisor_user_id} IS NULL)
    OR (${table.outreach_capacity} IS NOT NULL AND ${table.outreach_capacity} > 0
      AND ${table.registration_closes_at} IS NOT NULL AND ${table.registration_closes_at} <= ${table.starts_at}
      AND ${table.supervisor_user_id} IS NOT NULL AND ${table.event_type} = 'outreach'
      AND ${table.hour_category} = 'outreach')
  `,
    ),
  ],
);
