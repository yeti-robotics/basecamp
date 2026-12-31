import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    part_id: integer('part_id').references(() => parts.id),
    seller: text('seller').notNull(),
    date: date('date').notNull(),
    quantity: integer('quantity').notNull(),
    requester_id: text('requester_id').references(() => user.id),
    additional_information: text('additional_information'),
    order_state: text('order_state').notNull(),
  },
  (table) => [
    index('orders_part_idx').on(table.part_id),
    index('orders_requester_idx').on(table.requester_id),
    check(
      'orders_valid_procurement_check',
      sql`${table.part_id} is not null and ${table.quantity} > 0 and ${table.order_state} in ('requested', 'approved', 'ordered', 'received', 'cancelled')`,
    ),
  ],
);

export const parts = pgTable(
  'parts',
  {
    id: serial('id').primaryKey(),
    upc_code: text('upc_code'),
    name: text('name').notNull(),
    description: text('description'),
    part_number: text('part_number'),
    revision: text('revision'),
    category: text('category'),
    version: integer('version').notNull().default(0),
    source: text('source').notNull().default('purchased'),
    manufacturing_status: text('manufacturing_status'),
  },
  (table) => [
    index('parts_normalized_upc_idx').on(sql`lower(trim(${table.upc_code}))`),
    uniqueIndex('parts_part_number_uidx').on(sql`lower(trim(${table.part_number}))`),
    check('parts_source_check', sql`${table.source} in ('purchased', 'manufactured')`),
    check(
      'parts_purchased_upc_check',
      sql`${table.source} <> 'purchased' or ${table.upc_code} is not null`,
    ),
    check(
      'parts_manufacturing_status_check',
      sql`(${table.source} = 'purchased' and ${table.manufacturing_status} is null) or (${table.source} = 'manufactured' and ${table.manufacturing_status} is not null and ${table.manufacturing_status} in ('designing', 'ready', 'in_progress', 'complete'))`,
    ),
  ],
);

export const inventory_movements = pgTable(
  'inventory_movements',
  {
    id: serial('id').primaryKey(),
    part_id: integer('part_id').references(() => parts.id),
    quantity_delta: integer('quantity_delta').notNull(),
    reason: text('reason').notNull(),
    occured_at: timestamp('occured_at', { withTimezone: true }).notNull().defaultNow(),
    user_id: text('user_id').references(() => user.id),
    kind: text('kind').notNull().default('adjustment'),
    order_id: integer('order_id').references(() => orders.id),
  },
  (table) => [
    index('inventory_movements_part_idx').on(table.part_id, table.occured_at),
    uniqueIndex('inventory_movements_order_uidx').on(table.order_id),
    check(
      'inventory_movements_valid_delta_check',
      sql`${table.part_id} is not null and ${table.quantity_delta} <> 0 and ((${table.kind} = 'receipt' and ${table.order_id} is not null and ${table.quantity_delta} > 0) or (${table.order_id} is null and ((${table.kind} = 'incoming' and ${table.quantity_delta} > 0) or (${table.kind} = 'outgoing' and ${table.quantity_delta} < 0) or ${table.kind} = 'adjustment')))`,
    ),
  ],
);

export const part_revisions = pgTable(
  'part_revisions',
  {
    id: serial('id').primaryKey(),
    part_id: integer('part_id')
      .notNull()
      .references(() => parts.id),
    name: text('name').notNull(),
    description: text('description'),
    revision: text('revision'),
    category: text('category'),
    upc_code: text('upc_code'),
    changed_at: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
    user_id: text('user_id').references(() => user.id),
  },
  (table) => [index('part_revisions_part_idx').on(table.part_id, table.changed_at)],
);
