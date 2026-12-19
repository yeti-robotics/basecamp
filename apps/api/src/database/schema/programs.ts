import type { Membership, Program } from '@repo/contracts/outreach';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { seasons } from './seasons.js';

const auditFields = () => ({
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  created_by: text('created_by')
    .references(() => user.id)
    .notNull(),
});

export const outreachPrograms = pgTable(
  'outreach_programs',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    program_type: text('program_type').$type<Program['type']>().notNull(),
    people_reached: integer('people_reached'),
    partner_name: text('partner_name').notNull(),
    first_program: text('first_program').$type<NonNullable<Program['firstProgram']>>(),
    team_number: text('team_number'),
    default_location: text('default_location').notNull(),
    lead_user_id: text('lead_user_id').references(() => user.id),
    allow_swaps: boolean('allow_swaps').default(true).notNull(),
    status: text('status').$type<Program['status']>().default('active').notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    ...auditFields(),
  },
  (t) => [check('program_reach_nonnegative', sql`${t.people_reached} >= 0`)],
);

const scopedFields = () => ({
  id: serial('id').primaryKey(),
  program_id: integer('program_id')
    .notNull()
    .references(() => outreachPrograms.id),
  season_id: integer('season_id')
    .notNull()
    .references(() => seasons.id),
  starts_on: date('starts_on').notNull(),
  ...auditFields(),
});

export const outreachSchedules = pgTable(
  'outreach_schedules',
  {
    ...scopedFields(),
    ends_on: date('ends_on').notNull(),
    interval_weeks: integer('interval_weeks').notNull().default(1),
    days_of_week: integer('days_of_week').array().notNull(),
    local_start_time: text('local_start_time').notNull(),
    local_end_time: text('local_end_time').notNull(),
    timezone: text('timezone').notNull(),
    location: text('location').notNull(),
    capacity: integer('capacity').notNull(),
    registration_lead_minutes: integer('registration_lead_minutes').notNull().default(0),
    supervisor_user_id: text('supervisor_user_id').references(() => user.id),
    exceptions: jsonb('exceptions').notNull().default([]),
  },
  (t) => [
    unique('outreach_schedule_scope').on(t.id, t.program_id, t.season_id),
    check(
      'outreach_schedule_limits',
      sql`${t.starts_on} <= ${t.ends_on} AND ${t.interval_weeks} > 0 AND ${t.capacity} > 0 AND ${t.registration_lead_minutes} >= 0`,
    ),
  ],
);

export const outreachProgramMemberships = pgTable(
  'outreach_program_memberships',
  {
    ...scopedFields(),
    user_id: text('user_id')
      .notNull()
      .references(() => user.id),
    role: text('role').$type<Membership['role']>().notNull().default('regular'),
    ends_on: date('ends_on'),
    ended_at: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [unique('outreach_member_identity').on(t.id, t.user_id)],
);
