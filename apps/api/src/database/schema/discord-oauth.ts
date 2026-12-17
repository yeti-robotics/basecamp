import { sql } from 'drizzle-orm';
import { check, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const discordOAuthSettings = pgTable(
  'discord_oauth_settings',
  {
    id: integer('id').primaryKey().default(1),
    active: text('active_ciphertext').notNull(),
    pending: text('pending_ciphertext'),
  },
  (table) => [check('discord_oauth_singleton_check', sql`${table.id} = 1`)],
);

// Operator setup can happen before any Basecamp user exists.
export const discordOAuthRecoveryAudit = pgTable('discord_oauth_recovery_audit', {
  id: serial('id').primaryKey(),
  action: text('action').notNull(),
  clientId: text('client_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
