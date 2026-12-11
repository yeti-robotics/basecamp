import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, gte, lte } from 'drizzle-orm';
import { BootstrapService } from '../access/bootstrap.service.js';
import { DatabaseService } from '../database/database.service.js';
import { seasons } from '../database/schema/index.js';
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
    private readonly config: ConfigService,
  ) {}

  async accessFor(userId: string): Promise<ReadonlySet<SeasonPermission>> {
    const db = this.database.db;
    const seasonIds = await authorizationSeasonIds(db, this.timeZone());
    const membership = await effectiveSeasonMembership(db, userId, seasonIds);
    const permissions = seasonPermissions(membership);
    if (permissions.has('season.view')) return permissions;

    const canBootstrap = (await this.bootstrap.bootstrapDiscordIdForUser(userId)) !== null;
    return canBootstrap ? seasonPermissions(membership, true) : permissions;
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

  private timeZone(): string {
    return this.config.get<string>('BASECAMP_TIME_ZONE') ?? 'UTC';
  }
}
