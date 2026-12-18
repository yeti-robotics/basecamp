import type { ImportedEvent } from '@repo/contracts/integrations';
import {
  account,
  attendance,
  attendanceAudit,
  events,
  importedEvents,
  importedSources,
  integrationAudit,
  outreachAttendanceAudit,
  outreachPrograms,
  outreachRegistrations,
  seasons,
  teamSettings,
} from '../database/schema/index.js';
import type { Client, Tx } from './integrations.service.js';
import { catalog, importEvent, parseEvent, readEvents, resolve } from './outreach-import.js';

const student = '100000000000000001';
const otherStudent = '100000000000000002';
const source = 'c23ce764-34a0-4e95-8464-bc5033bb8afe';
const nextSource = '1bf3872b-49cf-4e19-bdc2-49aac8adfac3';
const base = {
  externalId: 'spring-showcase',
  day: '2026-11-01',
  name: 'Robotics Showcase',
  category: 'Community outreach',
  programId: null,
  engagements: 25,
  credits: [{ discordId: student, seconds: 3 * 3600, sourceIds: [source] }],
} satisfies ImportedEvent;

const current = { seasonId: 1, startsOn: '2026-08-01', endsOn: '2027-05-31' };
const client: Client = {
  id: 73,
  name: 'Sheet sync',
  digest: 'digest',
  scopes: ['members:resolve', 'outreach:import', 'outreach:impact', 'outreach:programs:read'],
  createdAt: new Date('2026-08-01T12:00:00Z'),
  expiresAt: null,
  rotatedAt: null,
  revokedAt: null,
  lastUsedAt: null,
  lastSuccessAt: null,
  reportedAt: null,
  report: null,
};

type Row = Record<string, unknown>;
function setup() {
  const data = new Map<unknown, Row[]>([
    [teamSettings, [{ timeZone: 'America/New_York' }]],
    [seasons, [current]],
    [account, [{ id: student, uid: 'student-1' }]],
    [outreachPrograms, [{ id: 11, name: 'Demonstrations' }]],
    [events, []],
    [importedEvents, []],
    [importedSources, []],
    [attendance, []],
    [outreachRegistrations, []],
    [outreachAttendanceAudit, []],
    [attendanceAudit, []],
    [integrationAudit, []],
  ]);
  function rows(table: unknown) {
    const result = data.get(table);
    if (!result) throw new Error('Unexpected query table');
    return result;
  }
  const externalEvents: Row[] = [];
  const select = vi.fn((fields?: Row) => ({
    from(table: unknown) {
      const sourceRows =
        table === events && fields?.id
          ? externalEvents
          : table === importedEvents && fields?.value
            ? rows(table).map((row) => ({ value: row.snapshot }))
            : rows(table);
      const result = sourceRows.map((row) => structuredClone(row));
      const query = Object.assign(Promise.resolve(result), {
        innerJoin: () => query,
        where: () => query,
        limit: () => query,
        for: () => query,
      });
      return query;
    },
  }));
  let id = 100;
  const insert = vi.fn((table: unknown) => ({
    values(values: Row) {
      const entry = { status: 'scheduled', outreach_schedule_id: null, ...values, id: ++id };
      rows(table).push(entry);
      return { returning: () => [entry] };
    },
  }));
  const update = vi.fn((table: unknown) => ({
    set(values: Row) {
      return {
        where() {
          const target = rows(table)[0];
          if (!target) throw new Error('Unexpected database update');
          Object.assign(target, values);
          return { returning: () => [target] };
        },
      };
    },
  }));
  const execute = vi.fn();
  return {
    tx: { select, insert, update, execute } as unknown as Tx,
    rows,
    externalEvents,
    select,
    insert,
    update,
    execute,
  };
}

beforeEach(() => vi.useFakeTimers().setSystemTime(new Date('2026-12-18T18:00:00Z')));
afterEach(() => vi.useRealTimers());

it('normalizes incoming labels and sorts source UUIDs case-insensitively', () => {
  const input = {
    ...base,
    name: ' Showcase  ',
    credits: [{ ...base.credits[0], sourceIds: [source.toUpperCase(), nextSource] }],
  };
  expect(parseEvent(input)).toMatchObject({
    name: 'Showcase',
    credits: [{ sourceIds: [nextSource, source] }],
  });
});

it.each([
  { ...base, day: '2026-11-99' },
  { ...base, engagements: -1 },
  { ...base, credits: [{ ...base.credits[0], seconds: 0 }] },
  { ...base, credits: [{ ...base.credits[0], sourceIds: [source, source.toUpperCase()] }] },
  { ...base, credits: [...base.credits, ...base.credits] },
  { ...base, credits: [...base.credits, { ...base.credits[0], discordId: otherStudent }] },
])('rejects malformed payloads and duplicate sources or students before writes', async (input) => {
  const { tx, execute, insert } = setup();
  await expect(importEvent(tx, client, input)).rejects.toMatchObject({ status: 400 });
  expect(execute).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
});

it.each([
  { scopes: ['outreach:import'], input: base, expected: 'outreach:impact' },
  {
    scopes: ['outreach:import', 'outreach:impact'],
    input: base,
    expected: 'members:resolve',
  },
  {
    scopes: ['outreach:import', 'outreach:impact', 'members:resolve'],
    input: { ...base, programId: 11 },
    expected: 'outreach:programs:read',
  },
] as { scopes: Client['scopes']; input: ImportedEvent; expected: string }[])(
  'requires $expected before touching the database',
  async ({ scopes, input, expected }) => {
    const { tx, execute } = setup();
    await expect(importEvent(tx, { ...client, scopes }, input)).rejects.toThrow(expected);
    expect(execute).not.toHaveBeenCalled();
  },
);

it('creates a single date-only event, aggregates the credit and retries without writes', async () => {
  const { tx, rows, insert, update } = setup();
  const input = {
    ...base,
    programId: 11,
    credits: [{ ...base.credits[0], sourceIds: [source, nextSource] }],
  };
  const created = await importEvent(tx, client, input);
  expect(created).toEqual({ id: 101, changed: true });
  expect(rows(events)).toEqual([
    expect.objectContaining({
      id: 101,
      event_type: 'outreach',
      starts_at: new Date('2026-11-01T04:00:00Z'),
      ends_at: new Date('2026-11-02T05:00:00Z'),
      outreach_capacity: 1,
      people_reached: 25,
      outreach_program_id: 11,
    }),
  ]);
  const [credit] = rows(attendance);
  expect(credit).toMatchObject({
    credited_seconds: 10800,
    status: 'manual',
    event_id: 101,
    user_id: 'student-1',
    checked_in_at: new Date('2026-11-01T04:00:00Z'),
    checked_out_at: new Date('2026-11-01T04:00:00Z'),
  });
  expect(rows(importedSources)).toHaveLength(2);
  expect(rows(outreachRegistrations)).toEqual([
    expect.objectContaining({ attendance_id: credit.id, attendance_outcome: 'present' }),
  ]);
  expect(rows(outreachAttendanceAudit)).toEqual([
    expect.objectContaining({ integration_id: 73, reason: 'Imported by Sheet sync (#73)' }),
  ]);
  expect(rows(attendanceAudit)).toEqual([
    expect.objectContaining({ action: 'record_created', attendance_id: credit.id }),
  ]);

  insert.mockClear();
  update.mockClear();
  await expect(importEvent(tx, client, input)).resolves.toEqual({ id: 101, changed: false });
  expect(insert).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it('corrects the same credit, preserves omitted reach and ignores unsubmitted credits', async () => {
  const { tx, rows } = setup();
  await importEvent(tx, client, base);
  const originalId = rows(attendance)[0].id;
  await importEvent(tx, client, {
    ...base,
    name: 'Corrected showcase name',
    engagements: undefined,
    credits: [{ ...base.credits[0], seconds: 14400 }],
  });
  expect(rows(attendance)).toHaveLength(1);
  expect(rows(attendance)[0]).toMatchObject({ id: originalId, credited_seconds: 14400 });
  expect(rows(events)[0]).toMatchObject({ name: 'Corrected showcase name', people_reached: 25 });
  expect(rows(attendanceAudit).at(-1)).toMatchObject({
    action: 'record_updated',
    before: { creditedSeconds: 10800 },
    after: { creditedSeconds: 14400 },
  });
  expect(rows(integrationAudit).at(-1)).toMatchObject({
    integrationId: client.id,
    action: 'updated',
    details: { sources: [source] },
  });
  await importEvent(tx, client, { ...base, engagements: 0, credits: [] });
  expect(rows(attendance)[0]).toMatchObject({ id: originalId, credited_seconds: 14400 });
  expect(rows(events)[0]).toMatchObject({ people_reached: 0 });
  expect(await readEvents(tx, client)).toMatchObject({
    events: [{ engagements: 0, credits: [{ discordId: student, seconds: 14400 }] }],
  });
  const returned = await readEvents(tx, client);
  expect(returned.events[0].credits[0]).not.toHaveProperty('userId');
  expect(returned.events[0].credits[0]).not.toHaveProperty('attendanceId');
  expect(returned.events[0]).not.toHaveProperty('conflict');
  rows(attendance)[0].credited_seconds = 1;
  expect((await readEvents(tx, client)).events[0].conflict).toBe(true);
});

it('tracks a new source behind an unchanged hours total without issuing another credit', async () => {
  const { tx, rows } = setup();
  await importEvent(tx, client, base);
  const merged = await importEvent(tx, client, {
    ...base,
    credits: [{ ...base.credits[0], sourceIds: [nextSource, source] }],
  });
  expect(merged.changed).toBe(true);
  expect(rows(attendance)).toHaveLength(1);
  expect(rows(attendanceAudit)).toHaveLength(1);
  expect(rows(importedSources)).toHaveLength(2);
  expect(rows(integrationAudit).at(-1)).toMatchObject({
    action: 'updated',
    details: { sources: [nextSource, source] },
  });
});

it('rejects a collision with an event created outside the integration', async () => {
  const { tx, externalEvents, insert } = setup();
  externalEvents.push({ id: 99 });
  await expect(importEvent(tx, client, base)).rejects.toThrow(
    'Existing opportunity requires review',
  );
  expect(insert).not.toHaveBeenCalled();
});

it('requires review for a registration without a spreadsheet-owned prior credit', async () => {
  const { tx, rows } = setup();
  await importEvent(tx, client, { ...base, credits: [] });
  rows(outreachRegistrations).push({ user_id: 'student-1', event_id: 101 });
  await expect(importEvent(tx, client, base)).rejects.toThrow('Registration already exists');
  expect(rows(attendance)).toHaveLength(0);
});

it('requires review for local credit edits and reused or removed source IDs', async () => {
  const { tx, rows } = setup();
  await importEvent(tx, client, base);
  const update = { ...base, credits: [{ ...base.credits[0], sourceIds: [nextSource] }] };
  await expect(importEvent(tx, client, update)).rejects.toThrow('Removing or transferring');
  const originalOwner = rows(importedSources)[0];
  originalOwner.eventId = 99;
  await expect(importEvent(tx, client, base)).rejects.toThrow('Source row already assigned');
  originalOwner.eventId = 101;
  rows(attendance)[0].credited_seconds = 900;
  await expect(importEvent(tx, client, base)).rejects.toThrow('Local credit change');
  expect(rows(attendance)).toHaveLength(1);
  expect(rows(attendanceAudit)).toHaveLength(1);
});

it('rejects edits to events changed outside the import and date changes without all credits', async () => {
  const { tx, rows } = setup();
  await importEvent(tx, client, base);
  await expect(
    importEvent(tx, client, { ...base, day: '2026-11-02', credits: [] }),
  ).rejects.toThrow('Include every credit');
  rows(events)[0].name = 'Local name change';
  await expect(importEvent(tx, client, base)).rejects.toThrow('event was changed outside');
});

it('rejects out-of-season dates, unknown programs and unresolved members', async () => {
  const { tx, rows } = setup();
  await expect(importEvent(tx, client, { ...base, day: '2026-12-19' })).rejects.toThrow(
    'Outside current season',
  );
  rows(outreachPrograms).length = 0;
  await expect(importEvent(tx, client, { ...base, programId: 28 })).rejects.toThrow(
    'Unknown or inactive program',
  );
  rows(account).length = 0;
  await expect(importEvent(tx, client, base)).rejects.toThrow('Check student mappings');
  expect(rows(events)).toHaveLength(0);
});

it('lists the current season and active programs and only resolves requested Discord IDs', async () => {
  const { tx, rows } = setup();
  await expect(catalog(tx)).resolves.toEqual({
    ...current,
    timeZone: 'America/New_York',
    today: '2026-12-18',
    programs: [{ id: 11, name: 'Demonstrations' }],
  });
  await expect(resolve(tx, { discordIds: [student] })).resolves.toEqual({ matched: [student] });
  await expect(resolve(tx, { discordIds: [] })).resolves.toEqual({ matched: [] });
  await expect(resolve(tx, { discordIds: [123] })).rejects.toMatchObject({ status: 400 });
  rows(account).push({ id: student, uid: 'conflict' });
  await expect(resolve(tx, { discordIds: [student] })).rejects.toThrow('Ambiguous student link');
  rows(seasons).length = 0;
  await expect(catalog(tx)).rejects.toThrow('Expected one active season');
});
