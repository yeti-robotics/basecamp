import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { type SQL, sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import { absenceRequests, attendance, attendanceAudit } from '../database/schema/index.js';
import { AbsenceRequestsService } from './absence-requests.service.js';

const now = new Date('2026-12-01T20:00:00.000Z');
const event = {
  id: 7,
  status: 'scheduled',
  hour_category: 'meeting',
  event_type: 'meeting',
  starts_at: new Date('2026-12-01T17:00:00.000Z'),
  ends_at: new Date('2026-12-01T20:00:00.000Z'),
};
const request = { id: 3, user_id: 'student-1', decision: null };

function query(rows: unknown[]) {
  const builder = Object.assign(Promise.resolve(rows), {
    getSQL: () => sql`select 1`,
    from: vi.fn(() => builder),
    innerJoin: vi.fn(() => builder),
    where: vi.fn((_condition: SQL | undefined) => builder),
    orderBy: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    for: vi.fn(() => builder),
  });
  return builder;
}

function fixture() {
  const insert = vi.fn((_table: unknown) => ({
    values: vi.fn(() => ({ onConflictDoNothing: vi.fn(), returning: vi.fn() })),
  }));
  const tx = { select: vi.fn(), insert, update: vi.fn() };
  const db = {
    select: vi.fn(),
    transaction: vi.fn(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx)),
  };
  const roster = {
    getOwnCurrent: vi.fn().mockResolvedValue({
      season_id: 4,
      state: 'active',
      started_at: event.starts_at,
      joined_at: event.starts_at,
      ended_at: null,
    }),
  };
  const authorization = { allows: vi.fn().mockResolvedValue(true) };
  const service = new AbsenceRequestsService(
    { db } as never,
    roster as never,
    authorization as never,
  );
  return { service, db, tx, roster, authorization };
}

function condition(builder: ReturnType<typeof query>) {
  const predicate = builder.where.mock.calls[0]?.[0];
  if (!predicate) throw new Error('Expected an absence query restriction');
  return new PgDialect().sqlToQuery(predicate);
}

it('loads requests for the caller and limits eligible meetings to their active season', async () => {
  const { service, db } = fixture();
  const own = query([request]);
  const available = query([event]);
  db.select.mockReturnValueOnce(own).mockReturnValueOnce(available).mockReturnValue(query([]));

  await expect(service.own('student-1', now)).resolves.toEqual({
    canRequest: true,
    meetings: [event],
    requests: [request],
  });
  expect(condition(own)).toMatchObject({ params: ['student-1'] });
  expect(condition(available)).toMatchObject({
    params: [4, 'scheduled', 'meeting', 'extra_meeting'],
  });
});

it('lets a removed member read their own past requests but rejects new submissions', async () => {
  const { service, db, roster } = fixture();
  roster.getOwnCurrent.mockResolvedValue(null);
  db.select.mockReturnValueOnce(query([request]));
  await expect(service.own('student-1', now)).resolves.toEqual({
    canRequest: false,
    meetings: [],
    requests: [request],
  });
  await expect(service.submit('student-1', 7, 'Family event', now)).rejects.toBeInstanceOf(
    ForbiddenException,
  );
  expect(db.transaction).not.toHaveBeenCalled();
});

it('submits the request against the selected required meeting without adding attendance', async () => {
  const { service, tx } = fixture();
  const eligible = query([event]);
  tx.select.mockReturnValueOnce(eligible).mockReturnValueOnce(query([]));
  const returning = vi.fn().mockResolvedValue([{ id: 3 }]);
  const onConflictDoNothing = vi.fn(() => ({ returning }));
  const values = vi.fn(() => ({ onConflictDoNothing }));
  tx.insert.mockReturnValue({ values } as never);
  await expect(service.submit('student-1', 7, 'Family event', now)).resolves.toEqual({ id: 3 });
  expect(condition(eligible).params).toEqual([7, 4, 'scheduled', 'meeting', 'extra_meeting']);
  expect(tx.insert).toHaveBeenCalledExactlyOnceWith(absenceRequests);
  expect(values).toHaveBeenCalledWith({
    user_id: 'student-1',
    event_id: 7,
    reason: 'Family event',
  });
  expect(onConflictDoNothing).toHaveBeenCalledWith({
    target: [absenceRequests.user_id, absenceRequests.event_id],
  });
});

it('rejects a meeting that is outside the selectable schedule', async () => {
  const { service, tx } = fixture();
  tx.select.mockReturnValueOnce(query([]));
  await expect(service.submit('student-1', 7, 'Family event', now)).rejects.toBeInstanceOf(
    BadRequestException,
  );
  expect(tx.insert).not.toHaveBeenCalled();
});

it('checks the staff permission before reading or updating the review queue', async () => {
  const { service, db, authorization } = fixture();
  authorization.allows.mockResolvedValue(false);
  await expect(service.pending('student-1')).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.review('student-1', 3, 'approved')).rejects.toBeInstanceOf(
    ForbiddenException,
  );
  expect(authorization.allows).toHaveBeenCalledWith('student-1', 'attendance.manage');
  expect(db.select).not.toHaveBeenCalled();
  expect(db.transaction).not.toHaveBeenCalled();

  authorization.allows.mockResolvedValue(true);
  const pending = query([request]);
  db.select.mockReturnValueOnce(pending);
  await expect(service.pending('mentor-1')).resolves.toEqual([request]);
  expect(condition(pending).sql).toContain('"absence_requests"."decision" is null');
});

it('records the excuse and audit alongside an approval', async () => {
  const { service, tx } = fixture();
  const pending = query([{ request, event }]);
  tx.select.mockReturnValueOnce(pending).mockReturnValueOnce(query([]));
  const excuse = {
    id: 10,
    user_id: 'student-1',
    event_id: 7,
    status: 'excused',
    category: 'meeting',
    checked_in_at: event.starts_at,
    checked_out_at: event.ends_at,
  };
  const recordValues = vi.fn(() => ({ returning: vi.fn().mockResolvedValue([excuse]) }));
  const auditValues = vi.fn();
  const update = vi.fn(() => ({ where: vi.fn() }));
  tx.insert
    .mockReturnValueOnce({ values: recordValues } as never)
    .mockReturnValueOnce({ values: auditValues } as never);
  tx.update.mockReturnValueOnce({ set: update });

  await expect(service.review('mentor-1', 3, 'approved')).resolves.toEqual({
    decision: 'approved',
  });
  expect(pending.for).toHaveBeenCalledWith('update');
  expect(tx.insert.mock.calls.map(([table]) => table)).toEqual([attendance, attendanceAudit]);
  expect(recordValues).toHaveBeenCalledWith(
    expect.objectContaining({ user_id: 'student-1', event_id: 7, status: 'excused' }),
  );
  expect(auditValues).toHaveBeenCalledWith(
    expect.objectContaining({
      actor_user_id: 'mentor-1',
      subject_user_id: 'student-1',
      attendance_id: 10,
    }),
  );
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({ decision: 'approved', reviewed_by: 'mentor-1' }),
  );
});

it('declines without credit and refuses repeated or cancelled approvals', async () => {
  const { service, tx } = fixture();
  tx.select
    .mockReturnValueOnce(query([{ request, event }]))
    .mockReturnValueOnce(query([{ request: { ...request, decision: 'declined' }, event }]))
    .mockReturnValueOnce(query([{ request, event: { ...event, status: 'cancelled' } }]));
  const update = vi.fn(() => ({ where: vi.fn() }));
  tx.update.mockReturnValueOnce({ set: update });
  await expect(service.review('mentor-1', 3, 'declined')).resolves.toEqual({
    decision: 'declined',
  });
  await expect(service.review('mentor-1', 3, 'approved')).rejects.toBeInstanceOf(ConflictException);
  await expect(service.review('mentor-1', 3, 'approved')).rejects.toBeInstanceOf(ConflictException);
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ decision: 'declined' }));
  expect(tx.insert).not.toHaveBeenCalled();
});
