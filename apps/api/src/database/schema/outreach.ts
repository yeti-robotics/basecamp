import {
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { attendance } from './attendance.js';
import { user } from './auth.js';
import { events } from './events.js';

export const outreachRegistrations = pgTable(
  'outreach_registrations',
  {
    event_id: integer('event_id')
      .notNull()
      .references(() => events.id),
    user_id: text('user_id')
      .notNull()
      .references(() => user.id),
    registered_at: timestamp('registered_at').defaultNow().notNull(),
    withdrawn_at: timestamp('withdrawn_at'),
    attendance_id: integer('attendance_id').unique(),
  },
  (table) => [
    primaryKey({ columns: [table.event_id, table.user_id] }),
    foreignKey({
      name: 'outreach_registrations_attendance_event_user_fk',
      columns: [table.attendance_id, table.event_id, table.user_id],
      foreignColumns: [attendance.id, attendance.event_id, attendance.user_id],
    }),
    index('outreach_registrations_user_id_idx').on(table.user_id),
  ],
);
