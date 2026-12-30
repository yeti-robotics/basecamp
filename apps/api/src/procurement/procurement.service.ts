import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, gt, gte, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorizationLock } from '../access/authorization-lock.js';
import { DatabaseService } from '../database/database.service.js';
import {
  inventory_movements,
  orders,
  part_revisions,
  parts,
  season_memberships,
  seasons,
  user,
} from '../database/schema/index.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';
import { type ManufacturingStatus, validateManufacturingTransition } from './manufacturing.js';

const createPart = z
  .object({
    name: z.string().trim().min(1).max(200),
    partNumber: z.string().trim().min(1).max(100),
    source: z.enum(['manufactured', 'purchased']),
    upc: z.string().trim().min(1).max(100).optional(),
  })
  .refine((part) => part.source !== 'purchased' || !!part.upc);
const editPart = z.object({
  version: z.number().int().nonnegative().max(2147483647),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000),
  revision: z.string().trim().max(100),
  category: z.string().trim().max(100),
  upc: z.string().trim().max(100),
});
const adjustmentInput = z.object({
  delta: z
    .number()
    .int()
    .min(-2147483647)
    .max(2147483647)
    .refine((value) => value !== 0),
  reason: z.string().trim().min(1).max(500),
});
const orderInput = z.object({
  partId: z.number().int().positive(),
  seller: z.string().trim().min(1).max(200),
  quantity: z.number().int().positive().max(2147483647),
});
const orderStatus = z.enum(['approved', 'ordered', 'received', 'cancelled']);
const changeStatus = z.object({
  status: z.enum(['designing', 'ready', 'in_progress', 'complete']),
  completedQuantity: z.number().int().positive().max(2147483647).optional(),
});

@Injectable()
export class ProcurementService {
  constructor(
    private readonly database: DatabaseService,
    private readonly zones: TeamTimeZone,
  ) {}

  async list(actorId: string) {
    const { canManage } = await this.permissions(actorId);
    const items = await this.database.db
      .select({
        id: parts.id,
        name: parts.name,
        partNumber: parts.part_number,
        description: parts.description,
        revision: parts.revision,
        category: parts.category,
        upc: parts.upc_code,
        version: parts.version,
        source: parts.source,
        status: parts.manufacturing_status,
        quantityOnHand: sql<number>`coalesce((select sum(m.quantity_delta) from inventory_movements m where m.part_id = "parts"."id"), 0)::float8`,
      })
      .from(parts)
      .orderBy(parts.name, parts.id);
    return { items, canManage };
  }

  async detail(actorId: string, id: number) {
    const [part] = await this.database.db
      .select({
        id: parts.id,
        name: parts.name,
        partNumber: parts.part_number,
        description: parts.description,
        revision: parts.revision,
        category: parts.category,
        upc: parts.upc_code,
        version: parts.version,
        source: parts.source,
        status: parts.manufacturing_status,
        quantityOnHand: sql<number>`coalesce((select sum(m.quantity_delta) from inventory_movements m where m.part_id = "parts"."id"), 0)::float8`,
      })
      .from(parts)
      .where(eq(parts.id, id));
    if (!part) throw new NotFoundException('Part not found');
    const movements = await this.database.db
      .select({
        id: inventory_movements.id,
        reason: inventory_movements.reason,
        quantity: inventory_movements.quantity_delta,
      })
      .from(inventory_movements)
      .where(eq(inventory_movements.part_id, id))
      .orderBy(inventory_movements.id);
    const partOrders = await this.database.db
      .select({
        id: orders.id,
        seller: orders.seller,
        quantity: orders.quantity,
        state: orders.order_state,
      })
      .from(orders)
      .where(eq(orders.part_id, id))
      .orderBy(orders.id);
    const revisions = await this.database.db
      .select({
        id: part_revisions.id,
        revision: part_revisions.revision,
        name: part_revisions.name,
        description: part_revisions.description,
        category: part_revisions.category,
        upc: part_revisions.upc_code,
        actor: sql<string | null>`coalesce(${user.preferredName}, ${user.name})`,
        changedAt: part_revisions.changed_at,
      })
      .from(part_revisions)
      .leftJoin(user, eq(part_revisions.user_id, user.id))
      .where(eq(part_revisions.part_id, id))
      .orderBy(part_revisions.id);
    return { part, movements, orders: partOrders, revisions, ...(await this.permissions(actorId)) };
  }

  async create(actorId: string, input: unknown) {
    const parsed = createPart.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Enter a name and part number');
    try {
      return await this.database.db.transaction(async (tx) => {
        await this.requireStaff(tx, actorId);
        const [part] = await tx
          .insert(parts)
          .values({
            name: parsed.data.name,
            part_number: parsed.data.partNumber,
            source: parsed.data.source,
            manufacturing_status: parsed.data.source === 'manufactured' ? 'designing' : null,
            upc_code: parsed.data.source === 'purchased' ? parsed.data.upc! : null,
          })
          .returning({ id: parts.id });
        await tx.insert(part_revisions).values({
          part_id: part.id,
          name: parsed.data.name,
          upc_code: parsed.data.source === 'purchased' ? parsed.data.upc! : null,
          user_id: actorId,
        });
        return part;
      });
    } catch (error) {
      if ((error as { code?: string; cause?: { code?: string } }).cause?.code === '23505')
        throw new ConflictException('Part number already exists');
      throw error;
    }
  }

  async edit(actorId: string, id: number, input: unknown) {
    const parsed = editPart.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Enter valid part details');
    return this.database.db.transaction(async (tx) => {
      await this.requireStaff(tx, actorId);
      const [part] = await tx.select().from(parts).where(eq(parts.id, id)).for('update');
      if (!part) throw new NotFoundException('Part not found');
      if (part.version !== parsed.data.version)
        throw new ConflictException('Part changed since you opened it. Reload and try again');
      if (part.source === 'purchased' && !parsed.data.upc)
        throw new BadRequestException('UPC is required for purchased parts');
      const next = {
        name: parsed.data.name,
        description: parsed.data.description || null,
        revision: parsed.data.revision || null,
        category: parsed.data.category || null,
        upc_code: part.source === 'purchased' ? parsed.data.upc : null,
      };
      if (
        part.name === next.name &&
        part.description === next.description &&
        part.revision === next.revision &&
        part.category === next.category &&
        part.upc_code === next.upc_code
      )
        return { id };
      if (part.version === 2147483647)
        throw new ConflictException('Part has reached its revision limit');
      await tx
        .update(parts)
        .set({ ...next, version: part.version + 1 })
        .where(eq(parts.id, id));
      await tx.insert(part_revisions).values({ part_id: id, ...next, user_id: actorId });
      return { id };
    });
  }

  async adjust(actorId: string, id: number, input: unknown) {
    const parsed = adjustmentInput.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Enter a nonzero quantity and a reason');
    return this.database.db.transaction(async (tx) => {
      await this.requireStaff(tx, actorId);
      const [part] = await tx.select().from(parts).where(eq(parts.id, id)).for('update');
      if (!part) throw new NotFoundException('Part not found');
      const [total] = await tx
        .select({
          quantity: sql<number>`coalesce(sum(${inventory_movements.quantity_delta}), 0)::float8`,
        })
        .from(inventory_movements)
        .where(eq(inventory_movements.part_id, id));
      if ((total?.quantity ?? 0) + parsed.data.delta < 0)
        throw new ConflictException('Adjustment would make inventory negative');
      const [movement] = await tx
        .insert(inventory_movements)
        .values({
          part_id: id,
          quantity_delta: parsed.data.delta,
          reason: parsed.data.reason,
          kind: 'adjustment',
          user_id: actorId,
        })
        .returning({ id: inventory_movements.id });
      return movement;
    });
  }

  async createOrder(actorId: string, input: unknown) {
    const parsed = orderInput.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Enter a seller and a positive quantity');
    return this.database.db.transaction(async (tx) => {
      await this.requireActiveMember(tx, actorId);
      const [part] = await tx
        .select()
        .from(parts)
        .where(eq(parts.id, parsed.data.partId))
        .for('update');
      if (!part) throw new NotFoundException('Part not found');
      if (part.source !== 'purchased')
        throw new BadRequestException('Only purchased parts can be ordered');
      const date = localDateInTimeZone(new Date(), await this.zones.get(tx));
      const [order] = await tx
        .insert(orders)
        .values({
          part_id: part.id,
          seller: parsed.data.seller,
          quantity: parsed.data.quantity,
          requester_id: actorId,
          date,
          order_state: 'requested',
        })
        .returning({ id: orders.id });
      return order;
    });
  }

  async updateOrder(actorId: string, id: number, input: unknown) {
    const parsed = z.object({ status: orderStatus }).safeParse(input);
    if (!parsed.success) throw new BadRequestException('Invalid order status');
    return this.database.db.transaction(async (tx) => {
      await this.requireStaff(tx, actorId);
      const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
      if (!order) throw new NotFoundException('Order not found');
      const next: Record<string, string> = {
        requested: 'approved',
        approved: 'ordered',
        ordered: 'received',
      };
      const canCancel =
        parsed.data.status === 'cancelled' &&
        ['requested', 'approved', 'ordered'].includes(order.order_state);
      if (!canCancel && next[order.order_state] !== parsed.data.status)
        throw new ConflictException('Invalid order status transition');
      await tx.update(orders).set({ order_state: parsed.data.status }).where(eq(orders.id, id));
      if (parsed.data.status === 'received') {
        if (!order.part_id) throw new ConflictException('Order has no part');
        await tx
          .select({ id: parts.id })
          .from(parts)
          .where(eq(parts.id, order.part_id))
          .for('update');
        await tx.insert(inventory_movements).values({
          part_id: order.part_id,
          order_id: id,
          quantity_delta: order.quantity,
          reason: 'Order receipt',
          kind: 'receipt',
          user_id: actorId,
        });
      }
      return { id, status: parsed.data.status };
    });
  }

  async transition(actorId: string, id: number, input: unknown) {
    const parsed = changeStatus.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Invalid manufacturing status or quantity');
    return this.database.db.transaction(async (tx) => {
      await this.requireStaff(tx, actorId);
      const [part] = await tx.select().from(parts).where(eq(parts.id, id)).for('update');
      if (!part) throw new NotFoundException('Part not found');
      if (part.source !== 'manufactured' || !part.manufacturing_status)
        throw new BadRequestException('Part is not manufactured');
      validateManufacturingTransition(
        part.manufacturing_status as ManufacturingStatus,
        parsed.data.status,
        parsed.data.completedQuantity,
      );
      await tx
        .update(parts)
        .set({ manufacturing_status: parsed.data.status })
        .where(eq(parts.id, id));
      if (parsed.data.status === 'complete') {
        await tx.insert(inventory_movements).values({
          part_id: id,
          quantity_delta: parsed.data.completedQuantity!,
          reason: 'Manufacturing completion',
          kind: 'incoming',
          user_id: actorId,
        });
      }
      return { id, status: parsed.data.status };
    });
  }

  private async permissions(actorId: string) {
    try {
      const role = await this.database.db.transaction((tx) =>
        this.requireActiveMember(tx, actorId),
      );
      return { canRequest: true, canManage: role === 'mentor' || role === 'team_admin' };
    } catch (error) {
      if (error instanceof ForbiddenException) return { canRequest: false, canManage: false };
      throw error;
    }
  }

  private async requireStaff(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    actorId: string,
  ) {
    const role = await this.requireActiveMember(tx, actorId);
    if (role !== 'mentor' && role !== 'team_admin')
      throw new ForbiddenException('Only active mentors and Team Admins can manage parts');
  }

  private async requireActiveMember(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    actorId: string,
  ) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtext('basecamp-season-dates'))`);
    await tx.execute(authorizationLock());
    const now = new Date();
    const date = localDateInTimeZone(now, await this.zones.get(tx));
    const [membership] = await tx
      .select({ role: season_memberships.role })
      .from(season_memberships)
      .innerJoin(seasons, eq(season_memberships.season_id, seasons.id))
      .innerJoin(user, eq(season_memberships.user_id, user.id))
      .where(
        and(
          eq(user.id, actorId),
          sql`${user.banned} IS NOT TRUE`,
          lte(seasons.starts_on, date),
          gte(seasons.ends_on, date),
          eq(season_memberships.state, 'active'),
          lte(season_memberships.joined_at, now),
          lte(season_memberships.started_at, now),
          or(isNull(season_memberships.ended_at), gt(season_memberships.ended_at, now)),
        ),
      )
      .limit(1);
    if (!membership) throw new ForbiddenException('An active season membership is required');
    return membership.role;
  }
}
