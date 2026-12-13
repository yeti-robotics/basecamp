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
  userId: 'student-1',
  memberName: 'Ada Lovelace',
  eventName: 'Open house',
  category: 'outreach',
  status: 'manual',
  checkedInAt: new Date('2026-11-01T05:30:00.000Z'),
  checkedOutAt: new Date('2026-11-02T05:15:00.000Z'),
  edited: true,
};

describe('AttendanceExportService', () => {
  it('exports local date and time serials, actual elapsed hours, and native booleans', async () => {
    const open = {
      ...record,
      id: 8,
      userId: null,
      memberName: null,
      eventName: null,
      category: 'meeting',
      status: 'normal',
      checkedInAt: new Date('2026-11-01T06:30:00.000Z'),
      checkedOutAt: null,
      edited: false,
    };
    const { service } = makeService([open, record]);

    expect(await service.rows(season, zone)).toEqual([
      [
        'Attendance ID',
        'Member ID',
        'Member Name',
        'Event',
        'Category',
        'Status',
        'Date',
        'Check In',
        'Check Out',
        'Recorded Hours',
        'Session Open',
        'Edited',
      ],
      [8, null, null, null, 'meeting', 'normal', 46327, 46327.0625, null, 0, true, false],
      [
        7,
        'student-1',
        'Ada Lovelace',
        'Open house',
        'outreach',
        'manual',
        46327,
        46327.0625,
        46328 + 15 / 1440,
        23.75,
        false,
        true,
      ],
    ]);
  });

  it('exports duration-only credits with a date and no invented clock times', async () => {
    const { service, query } = makeService([
      { ...record, checkedOutAt: record.checkedInAt, creditedSeconds: 8820 },
    ]);
    const [, row] = await service.rows(season, zone);
    expect(row.slice(6, 11)).toEqual([46327, null, null, 2.45, false]);
    const statement = new PgDialect().sqlToQuery(query.where.mock.calls[0][0]);
    expect(statement.sql).toContain('"attendance"."credited_seconds" is not null');
  });

  it('queries check-ins from the first local midnight through the final local day', async () => {
    const { service, query } = makeService([]);

    expect(await service.rows(season, zone)).toHaveLength(1);

    const statement = new PgDialect().sqlToQuery(query.where.mock.calls[0][0]);
    expect(statement.sql).toContain('"attendance"."checked_in_at" >= $1');
    expect(statement.sql).toContain('"attendance"."checked_in_at" < $2');
    expect(statement.params).toEqual(['2026-11-01T04:00:00.000Z', '2026-11-02T05:00:00.000Z']);
    expect(statement.sql).toContain(
      '"events"."outreach_capacity" is null or "attendance"."checked_out_at" is distinct from "attendance"."checked_in_at"',
    );
  });

  it('preserves fractional-hour team time zone offsets', async () => {
    const { service } = makeService([record]);

    const [, row] = await service.rows(season, 'Asia/Kolkata');

    expect(row.slice(6, 9)).toEqual([46327, 46327 + 11 / 24, 46328 + 645 / 1440]);
  });

  it('exports seasons with more than 10,000 matching records', async () => {
    const records = Array.from({ length: 10_001 }, (_, index) => ({
      ...record,
      id: 10_001 - index,
    }));
    const { service } = makeService(records);

    const rows = await service.rows(season, zone);

    expect(rows).toHaveLength(10_002);
    expect(rows[1][0]).toBe(10_001);
    expect(rows.at(-1)?.[0]).toBe(1);
  });
});
