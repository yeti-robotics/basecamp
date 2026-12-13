import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service.js';
import { seasons } from '../database/schema/seasons.js';
import { teamSettings } from '../database/schema/team-settings.js';
import { readTeamTimeZone } from '../database/team-time-zone.js';
import { seasonBounds } from '../seasons/season-timezone.js';
import { AccessService } from './access.service.js';
import { ActiveAccountGuard } from './active-account.guard.js';
import { authorizationLock } from './authorization-lock.js';
import { TeamAdminGuard } from './team-admin.guard.js';

const zones = new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]);
const input = z.strictObject({ timeZone: z.string().refine((zone) => zones.has(zone)) });

@Controller('api/access/time-zone')
@UseGuards(ActiveAccountGuard)
export class TimeZoneController {
  constructor(
    private readonly database: DatabaseService,
    private readonly access: AccessService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read() {
    return { timeZone: await readTeamTimeZone(this.database.db) };
  }

  @Put()
  @UseGuards(TeamAdminGuard)
  async save(@Session() { session, user }: UserSession, @Body() body: unknown) {
    if ('impersonatedBy' in session && session.impersonatedBy)
      throw new ForbiddenException('Stop impersonating before changing the team time zone.');
    const parsed = input.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Choose a valid IANA time zone.');
    const values = parsed.data;
    return this.database.db.transaction(async (tx) => {
      // Use the same lock order as season edits and attendance transitions.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('basecamp-season-dates'))`);
      await tx.execute(authorizationLock());
      const now = new Date();
      await this.access.assertTeamAdmin(tx, user.id, now);
      await tx
        .insert(teamSettings)
        .values(values)
        .onConflictDoUpdate({ target: teamSettings.id, set: values });
      await this.access.assertEffectiveAdminRemains(tx, now);

      const rows = await tx
        .select({ id: seasons.id, startsOn: seasons.starts_on, endsOn: seasons.ends_on })
        .from(seasons);
      for (const row of rows) {
        await tx
          .update(seasons)
          .set(seasonBounds(row.startsOn, row.endsOn, values.timeZone))
          .where(eq(seasons.id, row.id));
      }
      return values;
    });
  }
}
