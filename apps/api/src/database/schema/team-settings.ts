import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text } from 'drizzle-orm/pg-core';

export const teamSettings = pgTable(
  'team_settings',
  {
    id: integer('id').primaryKey().default(1),
    timeZone: text('time_zone').notNull(),
  },
  (table) => [check('team_settings_singleton', sql`${table.id} = 1`)],
);

// Branding can be saved before a team has chosen its time zone.
export const teamBranding = pgTable(
  'team_branding',
  {
    id: integer('id').primaryKey().default(1),
    name: text('name').notNull(),
    primary: text('primary_color').notNull(),
    secondary: text('secondary_color').notNull(),
    revision: text('revision').notNull(),
    logo: text('logo'),
    favicon: text('favicon'),
  },
  (table) => [check('team_branding_singleton', sql`${table.id} = 1`)],
);
