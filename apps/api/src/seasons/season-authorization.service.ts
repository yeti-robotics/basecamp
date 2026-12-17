import { Injectable } from '@nestjs/common';
import { and, gte, lte } from 'drizzle-orm';
import { BootstrapService } from '../access/bootstrap.service.js';
import { DatabaseService } from '../database/database.service.js';
import { seasons } from '../database/schema/index.js';
import { TeamTimeZone } from '../database/team-time-zone.js';
import {
  authorizationSeasonIds,
  effectiveSeasonMembership,
} from './effective-season-membership.js';
import { type SeasonPermission, seasonPermissions } from './season-permissions.js';
import { localDateInTimeZone } from './season-timezone.js';

@Injectable()
export class SeasonAuthorizationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly bootstrap: BootstrapService,
    private readonly zones: TeamTimeZone,
  ) {}

  async accessFor(userId: string): Promise<ReadonlySet<SeasonPermission>> {
    return (await this.resolveAccess(userId, 'optional')).permissions;
  }

  async resolveAccess(userId: string, purpose: 'optional' | 'seasons') {
    const db = this.database.db;
    const seasonIds = await authorizationSeasonIds(db, await this.timeZone(db));
    const membership = await effectiveSeasonMembership(db, userId, seasonIds);
    const permissions = seasonPermissions(membership);
    if (permissions.has('season.view')) return { permissions, bootstrapDiscordId: null };

    const bootstrapDiscordId = await this.bootstrap.bootstrapDiscordIdForUser(userId, purpose);
    return {
      permissions: bootstrapDiscordId ? seasonPermissions(membership, true) : permissions,
      bootstrapDiscordId,
    };
  }

  async allows(userId: string, permission: SeasonPermission): Promise<boolean> {
    return (await this.accessFor(userId)).has(permission);
  }

  async current(now: Date, timeZone: string) {
    const localToday = localDateInTimeZone(now, timeZone);
    const rows = await this.database.db
      .select({
        id: seasons.id,
        name: seasons.name,
        startsOn: seasons.starts_on,
        endsOn: seasons.ends_on,
      })
      .from(seasons)
      .where(and(lte(seasons.starts_on, localToday), gte(seasons.ends_on, localToday)))
      .limit(1);
    return rows[0] ?? null;
  }

  timeZone(db: Pick<DatabaseService['db'], 'select'>) {
    return this.zones.get(db);
  }
}
