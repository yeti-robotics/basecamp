import { sql } from 'drizzle-orm';
import { check, integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.js';

export const admissionSettings = pgTable(
  'admission_settings',
  {
    id: integer('id').primaryKey().default(1),
    guildId: text('guild_id'),
    policy: text('policy', { enum: ['guild', 'invite'] })
      .notNull()
      .default('guild'),
  },
  (table) => [
    check('admission_settings_singleton_check', sql`${table.id} = 1`),
    check('admission_settings_guild_check', sql`${table.guildId} ~ '^[0-9]{17,20}$'`),
    check('admission_settings_policy_check', sql`${table.policy} IN ('guild', 'invite')`),
  ],
);

export const admissionInvitations = pgTable(
  'admission_invitations',
  {
    discordId: text('discord_id').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    check('admission_invitations_discord_id_check', sql`${table.discordId} ~ '^[0-9]{17,20}$'`),
  ],
);

export const admissionApprovals = pgTable(
  'admission_approvals',
  {
    policy: text('policy', { enum: ['guild', 'invite'] }).notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.policy] }),
    check('admission_approvals_policy_check', sql`${table.policy} IN ('guild', 'invite')`),
  ],
);
