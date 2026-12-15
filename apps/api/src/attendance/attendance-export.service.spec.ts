import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import { AttendanceExportService } from './attendance-export.service.js';

const season = { starts_on: '2026-11-01', ends_on: '2026-11-01' };
const zone = 'America/New_York';

function makeService(records: unknown[]) {
  const query = Object.assign(Promise.resolve(records), {
    from: vi.fn(() => query),
    leftJoin: vi.fn(() => query),
    where: vi.fn((_condition: SQL) => query),
    orderBy: vi.fn(() => query),
  });
  const select = vi.fn(() => query);
  return { service: new AttendanceExportService({ db: { select } } as never), query };
}

const record = {
  id: 7,
  preferredName: ' Ada Lovelace ',
  firstName: null,
  lastName: null,
  eventName: 'Open house',
  checkedInAt: new Date('2026-11-01T05:30:00.000Z'),
  checkedOutAt: new Date('2026-11-02T05:15:00.000Z'),
  edited: true,
};

describe('AttendanceExportService', () => {
  it('exports local date and time serials, and native booleans', async () => {
    const open = {
      ...record,
      id: 8,
      preferredName: null,
      eventName: null,
      category: 'meeting',
      status: 'normal',
      checkedInAt: new Date('2026-11-01T06:30:00.000Z'),
      checkedOutAt: null,
      edited: false,
    };
    const { service } = makeService([open, record]);

    expect(await service.rows(season, zone)).toEqual([
      ['Member Name', 'Event', 'Date', 'Check In', 'Check Out', 'Session Open', 'Edited'],
      [null, null, 46327, 46327.0625, null, true, false],
      ['Ada Lovelace', 'Open house', 46327, 46327.0625, 46328 + 15 / 1440, false, true],
    ]);
  });

  it('uses roster names and never substitutes a Discord handle', async () => {
    const { service } = makeService([
      { ...record, memberName: 'discord-1' },
      {
        ...record,
        memberName: 'discord-2',
        preferredName: ' ',
        firstName: 'Grace',
        lastName: 'Hopper',
      },
      { ...record, memberName: 'discord-3', preferredName: null },
    ]);
    const rows = await service.rows(season, zone);
    expect(rows.slice(1).map((row) => row[0])).toEqual(['Ada Lovelace', 'Grace Hopper', null]);
  });

  it('queries check-ins from the first local midnight through the final local day', async () => {
    const { service, query } = makeService([]);

    expect(await service.rows(season, zone)).toHaveLength(1);

    const statement = new PgDialect().sqlToQuery(query.where.mock.calls[0][0]);
    expect(statement.sql).toContain('"attendance"."category" = $1');
    expect(statement.sql).toContain('"attendance"."checked_in_at" >= $2');
    expect(statement.sql).toContain('"attendance"."checked_in_at" < $3');
    expect(statement.params.slice(0, 3)).toEqual([
      'meeting',
      '2026-11-01T04:00:00.000Z',
      '2026-11-02T05:00:00.000Z',
    ]);
  });

  it('preserves fractional-hour team time zone offsets', async () => {
    const { service } = makeService([record]);

    const [, row] = await service.rows(season, 'Asia/Kolkata');

    expect(row.slice(2, 5)).toEqual([46327, 46327 + 11 / 24, 46328 + 645 / 1440]);
  });

  it('exports seasons with more than 10,000 matching records', async () => {
    const records = Array.from({ length: 10_001 }, (_, index) => ({
      ...record,
      preferredName: `Student ${10_001 - index}`,
    }));
    const { service } = makeService(records);

    const rows = await service.rows(season, zone);

    expect(rows).toHaveLength(10_002);
    expect(rows[1][0]).toBe('Student 10001');
    expect(rows.at(-1)?.[0]).toBe('Student 1');
  });
});
