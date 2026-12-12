import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { seasons } from './seasons.js';

export const requirementSets = pgTable(
  'requirement_sets',
  {
    id: serial('id').primaryKey(),
    season_id: integer('season_id')
      .notNull()
      .references(() => seasons.id),
    name: text('name').notNull(),
    is_default: boolean('is_default').notNull().default(false),
  },
  (t) => [
    uniqueIndex('requirement_sets_default_per_season').on(t.season_id).where(sql`${t.is_default}`),
  ],
);

export const requirementRules = pgTable(
  'requirement_rules',
  {
    id: serial('id').primaryKey(),
    set_id: integer('set_id')
      .notNull()
      .references(() => requirementSets.id),
    metric: text('metric', { enum: ['outreach', 'attendance'] }).notNull(),
    audience: text('audience', { enum: ['rookie', 'veteran', 'member', 'leadership'] }).notNull(),
    operator: text('operator', { enum: ['gte'] }).notNull(),
    threshold: numeric('threshold', { mode: 'number', precision: 12, scale: 2 }).notNull(),
    enabled: boolean('enabled').notNull(),
  },
  (t) => [
    unique('requirement_rules_per_audience').on(t.set_id, t.metric, t.audience),
    check('requirement_rules_operator', sql`${t.operator} = 'gte'`),
    check(
      'requirement_rules_metric_audience',
      sql`
      (${t.metric} = 'outreach' and ${t.audience} in ('rookie', 'veteran')) or
      (${t.metric} = 'attendance' and ${t.audience} in ('member', 'leadership'))`,
    ),
    check(
      'requirement_rules_threshold',
      sql`
      ${t.threshold} >= 0 and ${t.threshold} <> 'NaN'
      and (${t.metric} <> 'attendance' or ${t.threshold} <= 100)`,
    ),
  ],
);

// Decisions are appended. A null decision restores the calculated result.
export const eligibilityOverrides = pgTable(
  'eligibility_overrides',
  {
    id: serial('id').primaryKey(),
    set_id: integer('set_id')
      .notNull()
      .references(() => requirementSets.id),
    user_id: text('user_id')
      .notNull()
      .references(() => user.id),
    actor_user_id: text('actor_user_id')
      .notNull()
      .references(() => user.id),
    eligible: boolean('eligible'),
    reason: text('reason').notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check('eligibility_overrides_reason', sql`length(trim(${t.reason})) > 0`),
    index('eligibility_overrides_latest').on(t.set_id, t.user_id, t.id.desc()),
  ],
);
