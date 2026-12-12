import { isDeepStrictEqual } from 'node:util';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { AccessService } from '../access/access.service.js';
import { authorizationLock } from '../access/authorization-lock.js';
import { activeStudent, studentProgress } from '../attendance/eligibility.js';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import {
  eligibilityOverrides,
  requirementRules,
  season_memberships,
  seasons,
  user,
} from '../database/schema/index.js';
import { ensureDefaultSet, loadRules, type Rule } from './requirements.js';
import { localDateInTimeZone } from './season-timezone.js';

interface SettingsChange {
  seasonId: number;
  originalRules: Rule[];
  rules: Rule[];
}

interface OverrideDecision {
  seasonId: number;
  userId: string;
  eligible: boolean | null;
  reason: string;
}

@Injectable()
export class EligibilityService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
    private readonly access: AccessService,
  ) {}

  async rules(id?: number) {
    const db = this.database.db;
    const { id: seasonId } = await this.resolveSeason(db, new Date(), id);
    return { seasonId, rules: await loadRules(db, seasonId) };
  }

  async save(actorId: string, { seasonId, rules, originalRules }: SettingsChange) {
    return this.database.db.transaction(async (tx) => {
      await tx.execute(authorizationLock());
      const now = new Date();
      await this.access.assertTeamAdmin(tx, actorId, now);
      await this.resolveSeason(tx, now, seasonId);
      const current = await loadRules(tx, seasonId);
      if (
        !current.every((rule) =>
          originalRules.some((original) => isDeepStrictEqual(original, rule)),
        )
      ) {
        throw new ConflictException(
          'Requirements changed since you opened this form. Reload the page and review the latest values before saving.',
        );
      }
      const setId = await ensureDefaultSet(tx, seasonId);
      await tx
        .insert(requirementRules)
        .values(rules.map((rule) => ({ ...rule, set_id: setId })))
        .onConflictDoUpdate({
          target: [requirementRules.set_id, requirementRules.metric, requirementRules.audience],
          set: { threshold: sql`excluded.threshold`, enabled: sql`excluded.enabled` },
        });
      return { seasonId, rules: await loadRules(tx, seasonId) };
    });
  }

  async roster() {
    const now = new Date();
    const db = this.database.db;
    const season = await this.resolveSeason(db, now);
    const results = await studentProgress(db, season, now);
    return {
      seasonId: season.id,
      members: results.map(({ member, eligibility, progress }) => ({
        userId: member.id,
        eligibility,
        noMeetings: progress.completedMeetings === progress.excusedMeetings,
      })),
    };
  }

  async override(actorId: string, decision: OverrideDecision) {
    return this.database.db.transaction(async (tx) => {
      await tx.execute(authorizationLock());
      const now = new Date();
      await this.access.assertTeamAdmin(tx, actorId, now);
      const { id: seasonId } = await this.resolveSeason(tx, now, decision.seasonId, true);
      const [student] = await tx
        .select({ id: season_memberships.id })
        .from(season_memberships)
        .innerJoin(user, eq(user.id, season_memberships.user_id))
        .where(and(activeStudent(seasonId, now), eq(user.id, decision.userId)));
      if (!student) throw new NotFoundException('Active student not found');
      const setId = await ensureDefaultSet(tx, seasonId);
      await tx.insert(eligibilityOverrides).values({
        set_id: setId,
        user_id: decision.userId,
        actor_user_id: actorId,
        eligible: decision.eligible,
        reason: decision.reason,
      });
      return { ok: true };
    });
  }

  // Only settings can target a future season. A stale form must never apply to another season.
  private async resolveSeason(
    db: Pick<AppDatabase, 'select'>,
    now: Date,
    id?: number,
    currentOnly = id === undefined,
  ) {
    const today = localDateInTimeZone(now, this.config.get<string>('BASECAMP_TIME_ZONE') ?? 'UTC');
    const [season] = await db
      .select()
      .from(seasons)
      .where(
        and(
          id === undefined ? undefined : eq(seasons.id, id),
          currentOnly ? lte(seasons.starts_on, today) : undefined,
          gte(seasons.ends_on, today),
        ),
      )
      .limit(1);
    if (!season) throw new NotFoundException('Season unavailable. Refresh and try again.');
    return season;
  }
}
