import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ImportedEvent } from '@repo/contracts/integrations';
import { and, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorizationLock } from '../access/authorization-lock.js';
import { activeMembership } from '../attendance/eligibility.js';
import {
  account,
  attendance,
  events,
  importedEvents,
  importedSources,
  integrationAudit,
  outreachPrograms,
  outreachRegistrations,
  type StoredEvent,
  season_memberships,
  seasons,
  user,
} from '../database/schema/index.js';
import { readTeamTimeZone } from '../database/team-time-zone.js';
import { localDateInTimeZone, seasonBounds } from '../seasons/season-timezone.js';
import { type Client, requireScope, type Tx } from './integrations.service.js';
import { saveCredit } from './save-credit.js';

const discordId = z.string().regex(/^\d{17,20}$/);
const label = z.string().trim().min(1).max(200);
const eventInput = z.strictObject({
  externalId: z.string().regex(/^[a-zA-Z0-9_.:-]{1,128}$/),
  name: label,
  category: label,
  day: z.iso.date(),
  programId: z.int().positive().max(2147483647).nullable(),
  engagements: z.int().min(0).max(2147483647).nullish(),
  credits: z
    .array(
      z.strictObject({
        discordId,
        seconds: z.int().positive().max(2147483647),
        sourceIds: z.array(z.uuid()).min(1).max(100),
      }),
    )
    .max(500),
});

export function parseEvent(input: unknown): ImportedEvent {
  const result = eventInput.safeParse(input);
  if (!result.success)
    throw new BadRequestException(
      'Check the event fields, member identifiers and credit durations',
    );
  const members = new Set<string>(),
    sources = new Set<string>();
  for (const credit of result.data.credits) {
    if (members.has(credit.discordId))
      throw new BadRequestException('Aggregate each member into a single credit');
    members.add(credit.discordId);
    credit.sourceIds = credit.sourceIds.map((id) => id.toLowerCase()).sort();
    for (const id of credit.sourceIds) {
      if (sources.has(id)) throw new BadRequestException('Duplicate source ID');
      sources.add(id);
    }
  }
  return result.data;
}
async function current(tx: Tx) {
  const timeZone = await readTeamTimeZone(tx);
  const today = localDateInTimeZone(new Date(), timeZone);
  const rows = await tx
    .select({ seasonId: seasons.id, startsOn: seasons.starts_on, endsOn: seasons.ends_on })
    .from(seasons)
    .where(and(lte(seasons.starts_on, today), gte(seasons.ends_on, today)));
  if (rows.length !== 1) throw new ConflictException('Expected one active season');
  return { ...rows[0], timeZone, today };
}
export async function catalog(tx: Tx) {
  const season = await current(tx);
  const programs = await tx
    .select({ id: outreachPrograms.id, name: outreachPrograms.name })
    .from(outreachPrograms)
    .where(eq(outreachPrograms.status, 'active'));
  return { ...season, programs };
}
async function members(tx: Tx, seasonId: number, ids: string[]) {
  const links = new Map<string, string>();
  if (!ids.length) return links;
  const rows = await tx
    .select({ id: account.accountId, uid: user.id })
    .from(account)
    .innerJoin(user, eq(account.userId, user.id))
    .innerJoin(season_memberships, eq(user.id, season_memberships.user_id))
    .where(
      and(
        eq(account.providerId, 'discord'),
        inArray(account.accountId, ids),
        activeMembership(seasonId, new Date()),
        or(isNull(user.banned), eq(user.banned, false)),
      ),
    );
  for (const row of rows) {
    if (links.has(row.id)) throw new ConflictException('Ambiguous member link');
    links.set(row.id, row.uid);
  }
  return links;
}
export async function resolve(tx: Tx, input: unknown) {
  const parsed = z.strictObject({ discordIds: z.array(discordId).max(1000) }).safeParse(input);
  if (!parsed.success) throw new BadRequestException('Invalid Discord IDs');
  const { seasonId } = await current(tx);
  return { matched: [...(await members(tx, seasonId, parsed.data.discordIds)).keys()] };
}
export async function readEvents(tx: Tx, client: Client) {
  const { seasonId, timeZone } = await current(tx);
  const owned = await tx
    .select()
    .from(importedEvents)
    .where(and(eq(importedEvents.integrationId, client.id), eq(importedEvents.seasonId, seasonId)));
  if (!owned.length) return { events: [] };
  // Check live records even when the client has no changes to send.
  const ids = owned.map((row) => row.eventId);
  const opportunities = await tx.select().from(events).where(inArray(events.id, ids));
  const marks = await tx.select().from(attendance).where(inArray(attendance.event_id, ids));
  const registrations = await tx
    .select()
    .from(outreachRegistrations)
    .where(inArray(outreachRegistrations.event_id, ids));
  const byId = new Map(opportunities.map((row) => [row.id, row]));
  const credits = new Map(marks.map((row) => [row.id, row]));
  const signedUp = new Map(registrations.map((row) => [row.attendance_id, row]));
  return {
    events: owned.map(({ eventId, snapshot: value }) => {
      const event = byId.get(eventId);
      const bounds = seasonBounds(value.day, value.day, timeZone);
      const conflict =
        !matchesSnapshot(event, value, seasonId, bounds) ||
        value.credits.some((c) => {
          const mark = credits.get(c.attendanceId);
          const registration = signedUp.get(c.attendanceId);
          return (
            mark?.event_id !== eventId ||
            mark.user_id !== c.userId ||
            mark.credited_seconds !== c.seconds ||
            mark.status !== 'manual' ||
            mark.category !== 'outreach' ||
            +mark.checked_in_at !== +bounds.started_at ||
            registration?.attendance_outcome !== 'present' ||
            !!registration.withdrawn_at
          );
        });
      return {
        ...value,
        ...(conflict ? { conflict: true } : {}),
        credits: value.credits.map(({ discordId, seconds, sourceIds }) => ({
          discordId,
          seconds,
          sourceIds,
        })),
      };
    }),
  };
}

function matchesSnapshot(
  event: typeof events.$inferSelect | undefined,
  old: StoredEvent,
  seasonId: number,
  bounds: ReturnType<typeof seasonBounds>,
) {
  return (
    event?.status === 'scheduled' &&
    event.season_id === seasonId &&
    event.event_type === 'outreach' &&
    event.outreach_schedule_id === null &&
    event.name === old.name &&
    event.outreach_program_id === old.programId &&
    event.people_reached === (old.engagements ?? null) &&
    +event.starts_at === +bounds.started_at &&
    +event.ends_at === +bounds.ended_at
  );
}

async function saveEvent(
  tx: Tx,
  client: Client,
  input: ImportedEvent,
  season: Awaited<ReturnType<typeof current>>,
  previous: typeof importedEvents.$inferSelect | undefined,
) {
  const { seasonId, timeZone } = season;
  const old = previous?.snapshot;
  const { started_at: starts_at, ended_at: ends_at } = seasonBounds(input.day, input.day, timeZone);
  const [collision] = await tx
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.season_id, seasonId),
        eq(events.event_type, 'outreach'),
        sql`lower(trim(${events.name}))=lower(${input.name})`,
        gte(events.starts_at, starts_at),
        sql`${events.starts_at}<${ends_at}`,
        previous ? sql`${events.id}<>${previous.eventId}` : undefined,
      ),
    )
    .limit(1);
  if (collision)
    throw new ConflictException('Existing opportunity requires review before importing');
  const capacity = new Set([...(old?.credits ?? []), ...input.credits].map((c) => c.discordId))
    .size;
  const fields = {
    name: input.name,
    starts_at,
    ends_at,
    registration_closes_at: starts_at,
    outreach_program_id: input.programId,
    people_reached: input.engagements ?? null,
  };
  if (!previous || !old) {
    const [event] = await tx
      .insert(events)
      .values({
        ...fields,
        season_id: seasonId,
        event_type: 'outreach',
        hour_category: 'outreach',
        time_zone: timeZone,
        location: 'Not recorded',
        outreach_capacity: Math.max(1, capacity),
        held_at: starts_at,
      })
      .returning({ id: events.id });
    await tx.insert(importedEvents).values({
      integrationId: client.id,
      eventId: event.id,
      externalId: input.externalId,
      seasonId,
      snapshot: { ...input, credits: [] },
    });
    return { id: event.id, changed: true };
  }
  const [event] = await tx
    .select()
    .from(events)
    .where(eq(events.id, previous.eventId))
    .for('update');
  const bounds = seasonBounds(old.day, old.day, timeZone);
  if (!matchesSnapshot(event, old, seasonId, bounds))
    throw new ConflictException('An imported event was changed outside this integration');
  const changed =
    input.name !== old.name ||
    input.category !== old.category ||
    input.day !== old.day ||
    input.programId !== old.programId ||
    input.engagements !== old.engagements ||
    capacity > (event.outreach_capacity ?? 0);
  if (changed)
    await tx
      .update(events)
      .set({
        ...fields,
        held_at: starts_at,
        outreach_capacity: Math.max(1, capacity, event.outreach_capacity ?? 0),
        updated_at: new Date(),
      })
      .where(eq(events.id, event.id));
  return { id: event.id, changed };
}

export async function importEvent(tx: Tx, client: Client, body: unknown) {
  const input = parseEvent(body);
  if (input.engagements !== undefined) requireScope(client, 'outreach:impact');
  if (input.credits.length) requireScope(client, 'members:resolve');
  if (input.programId !== null) requireScope(client, 'outreach:programs:read');
  await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtext('basecamp-season-dates'))`);
  await tx.execute(authorizationLock());
  const season = await current(tx);
  if (input.day < season.startsOn || input.day > season.today)
    throw new ConflictException('Outside current season or future date');
  const [previous] = await tx
    .select()
    .from(importedEvents)
    .where(
      and(
        eq(importedEvents.externalId, input.externalId),
        eq(importedEvents.integrationId, client.id),
      ),
    );
  if (previous && previous.seasonId !== season.seasonId)
    throw new ConflictException('Event belongs to another season');
  const old = previous?.snapshot;
  if (input.engagements === undefined) input.engagements = old?.engagements ?? null;
  if (input.programId !== null) {
    const [program] = await tx
      .select({ id: outreachPrograms.id })
      .from(outreachPrograms)
      .where(and(eq(outreachPrograms.id, input.programId), eq(outreachPrograms.status, 'active')));
    if (!program) throw new ConflictException('Unknown or inactive program');
  }
  const links = await members(
    tx,
    season.seasonId,
    input.credits.map((c) => c.discordId),
  );
  if (links.size !== input.credits.length || new Set(links.values()).size !== links.size)
    throw new ConflictException('Check member mappings');
  const credits = new Map((old?.credits ?? []).map((c) => [c.discordId, c]));
  if (old && old.day !== input.day && old.credits.some((c) => !links.has(c.discordId)))
    throw new ConflictException('Include every credit when changing date');
  const ids = input.credits.flatMap((c) => c.sourceIds);
  const known = ids.length
    ? await tx
        .select()
        .from(importedSources)
        .where(
          and(
            eq(importedSources.integrationId, client.id),
            inArray(importedSources.externalId, ids),
          ),
        )
    : [];
  const owners = new Map(known.map((x) => [x.externalId, x]));
  const event = await saveEvent(tx, client, input, season, previous);
  const changes: string[] = [];
  for (const credit of input.credits) {
    const uid = links.get(credit.discordId)!;
    const before = credits.get(credit.discordId);
    if (
      before &&
      (before.userId !== uid || before.sourceIds.some((id) => !credit.sourceIds.includes(id)))
    )
      throw new ConflictException('Removing or transferring source rows requires review');
    for (const id of credit.sourceIds) {
      const owner = owners.get(id);
      if (owner && (owner.userId !== uid || owner.eventId !== event.id || !before))
        throw new ConflictException('Source row already assigned');
      if (!owner)
        await tx
          .insert(importedSources)
          .values({ integrationId: client.id, eventId: event.id, externalId: id, userId: uid });
    }
    const next = await saveCredit(
      tx,
      client,
      event.id,
      uid,
      credit,
      input.day,
      old?.day,
      season.timeZone,
      before,
    );
    if (next.changed) changes.push(...credit.sourceIds);
    credits.set(credit.discordId, { ...credit, userId: uid, attendanceId: next.id });
  }
  const changed = event.changed || changes.length > 0;
  if (changed) {
    const snapshot: StoredEvent = { ...input, credits: [...credits.values()] };
    await tx.update(importedEvents).set({ snapshot }).where(eq(importedEvents.eventId, event.id));
    const { credits: _credits, ...metadata } = input;
    await tx.insert(integrationAudit).values({
      integrationId: client.id,
      action: previous ? 'updated' : 'created',
      eventId: event.id,
      details: { ...metadata, sources: changes },
    });
  }
  return { id: event.id, changed };
}
