import { and, desc, eq, lt } from 'drizzle-orm';
import type { AppDatabase } from '../database/database.service.js';
import {
  eligibilityOverrides,
  requirementRules,
  requirementSets,
  seasons,
} from '../database/schema/index.js';

export type Rule = Omit<typeof requirementRules.$inferSelect, 'id' | 'set_id'>;

export const defaultRules: Rule[] = [
  { metric: 'outreach', audience: 'rookie', operator: 'gte', threshold: 50, enabled: true },
  { metric: 'outreach', audience: 'veteran', operator: 'gte', threshold: 100, enabled: true },
  { metric: 'attendance', audience: 'member', operator: 'gte', threshold: 75, enabled: true },
  { metric: 'attendance', audience: 'leadership', operator: 'gte', threshold: 85, enabled: true },
];

type Writer = Pick<AppDatabase, 'select' | 'insert'>;

function seasonDefault(seasonId: number) {
  return and(eq(requirementSets.season_id, seasonId), eq(requirementSets.is_default, true));
}

export async function loadRules(
  db: Pick<AppDatabase, 'select'>,
  seasonId: number,
): Promise<Rule[]> {
  const rules = await db
    .select({
      metric: requirementRules.metric,
      audience: requirementRules.audience,
      operator: requirementRules.operator,
      threshold: requirementRules.threshold,
      enabled: requirementRules.enabled,
    })
    .from(requirementRules)
    .innerJoin(requirementSets, eq(requirementRules.set_id, requirementSets.id))
    .where(seasonDefault(seasonId));
  // Direct imports may have created seasons without their default set.
  return defaultRules.map(
    (fallback) =>
      rules.find(
        (rule) => rule.metric === fallback.metric && rule.audience === fallback.audience,
      ) ?? { ...fallback },
  );
}

export async function loadOverrides(
  db: Pick<AppDatabase, 'selectDistinctOn'>,
  seasonId: number,
  userId?: string,
): Promise<Map<string, boolean | null>> {
  const rows = await db
    .selectDistinctOn([eligibilityOverrides.user_id], {
      userId: eligibilityOverrides.user_id,
      eligible: eligibilityOverrides.eligible,
    })
    .from(eligibilityOverrides)
    .innerJoin(requirementSets, eq(eligibilityOverrides.set_id, requirementSets.id))
    .where(
      and(
        seasonDefault(seasonId),
        userId === undefined ? undefined : eq(eligibilityOverrides.user_id, userId),
      ),
    )
    .orderBy(eligibilityOverrides.user_id, desc(eligibilityOverrides.id));
  return new Map(rows.map((row) => [row.userId, row.eligible]));
}

// Called inside the season creation or settings transaction. Inheritance copies
// rules exactly once, never decisions or references to another season's rules.
export async function ensureDefaultSet(
  tx: Writer,
  seasonId: number,
  startsOn?: string,
): Promise<number> {
  const [created] = await tx
    .insert(requirementSets)
    .values({ season_id: seasonId, name: 'Season requirements', is_default: true })
    .onConflictDoNothing()
    .returning({ id: requirementSets.id });
  if (!created) {
    const [existing] = await tx
      .select({ id: requirementSets.id })
      .from(requirementSets)
      .where(seasonDefault(seasonId))
      .limit(1);
    if (!existing) throw new Error('Missing default requirement set');
    return existing.id;
  }
  const [prior] = startsOn
    ? await tx
        .select({ id: seasons.id })
        .from(seasons)
        .where(lt(seasons.ends_on, startsOn))
        .orderBy(desc(seasons.ends_on))
        .limit(1)
    : [];
  const rules = prior ? await loadRules(tx, prior.id) : defaultRules;
  await tx.insert(requirementRules).values(rules.map((rule) => ({ ...rule, set_id: created.id })));
  return created.id;
}
