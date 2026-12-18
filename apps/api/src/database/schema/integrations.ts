import type { ImportedEvent, Scope, SyncReport } from '@repo/contracts/integrations';
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { events } from './events.js';
import { seasons } from './seasons.js';

const instant = (key: string) => timestamp(key, { withTimezone: true });
export const integrations = pgTable('integrations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  digest: text('token_digest').unique(),
  scopes: jsonb('scopes').$type<Scope[]>().notNull(),
  createdAt: instant('created_at').notNull().defaultNow(),
  expiresAt: instant('expires_at'),
  rotatedAt: instant('rotated_at'),
  revokedAt: instant('revoked_at'),
  lastUsedAt: instant('last_used_at'),
  lastSuccessAt: instant('last_success_at'),
  reportedAt: instant('reported_at'),
  report: jsonb('report').$type<SyncReport>(),
});
export const integrationAudit = pgTable(
  'integration_audit',
  {
    id: serial('id').primaryKey(),
    integrationId: integer('integration_id')
      .notNull()
      .references(() => integrations.id),
    actorId: text('actor_id').references(() => user.id),
    action: text('action').notNull(),
    eventId: integer('event_id').references(() => events.id),
    details: jsonb('details'),
    createdAt: instant('created_at').notNull().defaultNow(),
  },
  (t) => [index('integration_history').on(t.integrationId, t.id)],
);

export type StoredEvent = Omit<ImportedEvent, 'credits'> & {
  credits: (ImportedEvent['credits'][number] & { userId: string; attendanceId: number })[];
};
export const importedEvents = pgTable(
  'imported_events',
  {
    eventId: integer('event_id')
      .primaryKey()
      .references(() => events.id),
    integrationId: integer('integration_id')
      .notNull()
      .references(() => integrations.id),
    seasonId: integer('season_id')
      .notNull()
      .references(() => seasons.id),
    externalId: text('external_id').notNull(),
    snapshot: jsonb('snapshot').$type<StoredEvent>().notNull(),
  },
  (t) => [unique('integration_external_event').on(t.integrationId, t.externalId)],
);
export const importedSources = pgTable(
  'imported_sources',
  {
    integrationId: integer('integration_id')
      .notNull()
      .references(() => integrations.id),
    externalId: text('external_id').notNull(),
    eventId: integer('event_id')
      .notNull()
      .references(() => importedEvents.eventId),
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
  },
  (t) => [primaryKey({ columns: [t.integrationId, t.externalId] })],
);
