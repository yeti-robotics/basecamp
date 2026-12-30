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
  parts,
  season_memberships,
  seasons,
  user,
} from '../database/schema/index.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import { localDateInTimeZone } from '../seasons/season-timezone.js';
import { type ManufacturingStatus, validateManufacturingTransition } from './manufacturing.js';

const createPart = z.object({
  name: z.string().trim().min(1).max(200),
  partNumber: z.string().trim().min(1).max(100),
  source: z.literal('manufactured'),
});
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
    const canManage = await this.canManage(actorId);
    const items = await this.database.db
      .select({
        id: parts.id,
        name: parts.name,
        partNumber: parts.part_number,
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
    return { part, movements, canManage: await this.canManage(actorId) };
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
            source: 'manufactured',
            manufacturing_status: 'designing',
            upc_code: null,
          })
          .returning({ id: parts.id });
        return part;
      });
    } catch (error) {
      if ((error as { code?: string; cause?: { code?: string } }).cause?.code === '23505')
        throw new ConflictException('Part number already exists');
      throw error;
    }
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

  private async canManage(actorId: string) {
    try {
      await this.database.db.transaction((tx) => this.requireStaff(tx, actorId));
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  private async requireStaff(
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
    if (membership?.role !== 'mentor' && membership?.role !== 'team_admin')
      throw new ForbiddenException('Only active mentors and Team Admins can manage parts');
  }
}
