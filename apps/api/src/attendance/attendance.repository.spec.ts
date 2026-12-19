import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AttendanceCreate,
  AttendanceRepository,
  type AttendanceTransaction,
  type AttendanceUpdate,
  getRequirementStatus,
} from './attendance.repository.js';

describe('AttendanceRepository', () => {
  function query() {
    return {
      select: vi.fn().mockReturnThis(),
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn(),
    };
  }
  const mockTx = {
    ...query(),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    returning: vi.fn(),
    execute: vi.fn().mockResolvedValue(undefined),
  };
  const tx = mockTx as unknown as AttendanceTransaction;
  const mockDb = {
    ...query(),
    transaction: vi.fn(async (callback: (tx: AttendanceTransaction) => Promise<unknown>) =>
      callback(tx),
    ),
  };
  const repository = new AttendanceRepository({ db: mockDb } as never);
  beforeEach(() => vi.clearAllMocks());

  it('takes authorization and per-user locks in a single transaction', async () => {
    await expect(
      repository.withUserTransition('member-a', async () => 'complete'),
    ).resolves.toMatchObject({
      value: 'complete',
    });

    expect(mockDb.transaction).toHaveBeenCalledTimes(1);
    expect(mockTx.execute).toHaveBeenCalledTimes(3);
    expect(new PgDialect().sqlToQuery(mockTx.execute.mock.calls[0][0]).sql).toContain(
      'basecamp-season-dates',
    );
    expect(new PgDialect().sqlToQuery(mockTx.execute.mock.calls[1][0]).sql).toContain(
      'basecamp-roster-admins',
    );
    expect(new PgDialect().sqlToQuery(mockTx.execute.mock.calls[2][0]).params).toContain(
      'member-a',
    );
  });

  const record: AttendanceCreate = {
    userId: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    checkedInAt: new Date('2026-10-31T14:00:00Z'),
    category: 'meeting',
    eventId: null,
  };
  const inserted = {
    user_id: record.userId,
    checked_in_at: record.checkedInAt,
    checked_out_at: null,
    category: record.category,
    event_id: null,
  };

  const checkedOutAt = new Date('2026-10-31T17:00:00Z');

  it('updates the exact open attendance row inspected by the caller', async () => {
    mockTx.returning.mockResolvedValueOnce([{ ...inserted, id: 42, checked_out_at: checkedOutAt }]);
    await repository.updateRecordInTransaction(tx, 42, record.userId, { checkedOutAt }, true);
    const query = new PgDialect().sqlToQuery(mockTx.where.mock.calls[0][0]);
    expect(query.sql).toContain('"attendance"."id" = $1');
    expect(query.sql).toContain('"attendance"."user_id" = $2');
    expect(query.sql).toContain('"attendance"."checked_out_at" is null');
    expect(query.params).toEqual([42, record.userId]);
  });

  describe('getLast', () => {
    it('returns the last attendance record for a user', async () => {
      mockDb.limit.mockResolvedValueOnce([{ ...inserted, id: 1, checked_out_at: checkedOutAt }]);
      const result = await repository.getLast(record.userId);
      expect(result._unsafeUnwrap()).toEqual({
        ...record,
        id: 1,
        checkedInAt: record.checkedInAt.toISOString(),
        checkedOutAt: checkedOutAt.toISOString(),
      });
    });

    it('returns null when there are no rows for the user', async () => {
      mockDb.limit.mockResolvedValueOnce([]);
      const result = await repository.getLast(record.userId);
      expect(result._unsafeUnwrap()).toEqual(null);
    });

    it.each([
      ['a user id that is not 32 characters', 'local-roster-seed-01'],
      ['a row with no user', null],
    ])('accepts %s', async (_case, userId) => {
      mockDb.limit.mockResolvedValueOnce([{ ...inserted, id: 2, user_id: userId }]);
      const result = await repository.getLast('local-roster-seed-01');
      expect(result._unsafeUnwrap()).toMatchObject({ id: 2, userId });
    });

    it.each([
      ['an empty user id', { user_id: '' }],
      ['an unknown category', { category: 'invalid-category' }],
    ])('rejects %s', async (_case, invalid) => {
      mockDb.limit.mockResolvedValueOnce([{ ...inserted, id: 3, ...invalid }]);
      const result = await repository.getLast(record.userId);
      expect(result.isErr()).toBe(true);
    });
  });

  describe('createRecordInTransaction', () => {
    it('inserts database columns and returns the parsed attendance record', async () => {
      mockTx.limit.mockResolvedValueOnce([]);
      mockTx.returning.mockResolvedValueOnce([{ id: 1, ...inserted }]);
      await expect(repository.createRecordInTransaction(tx, record)).resolves.toEqual({
        ...record,
        id: 1,
        checkedInAt: record.checkedInAt.toISOString(),
        checkedOutAt: null,
      });
      expect(mockTx.values).toHaveBeenCalledWith(inserted);
    });

    it('errors when an open session already exists', async () => {
      mockTx.limit.mockResolvedValueOnce([{ id: 1 }]);
      await expect(repository.createRecordInTransaction(tx, record)).rejects.toThrow(
        'already signed in',
      );
      expect(mockTx.insert).not.toHaveBeenCalled();
    });

    it('blocks direct credit for managed outreach', async () => {
      mockTx.limit.mockResolvedValueOnce([{ capacity: 10 }]);
      await expect(
        repository.createRecordInTransaction(tx, { ...record, eventId: 3 }),
      ).rejects.toThrow('from Outreach');
      expect(mockTx.insert).not.toHaveBeenCalled();
    });

    it('errors when no row is returned from the insert', async () => {
      mockTx.limit.mockResolvedValueOnce([]);
      mockTx.returning.mockResolvedValueOnce([]);
      await expect(repository.createRecordInTransaction(tx, record)).rejects.toThrow('not created');
    });
  });

  describe('updateRecordInTransaction', () => {
    it('updates the attendance row inspected under lock', async () => {
      const updates: AttendanceUpdate = { checkedOutAt, category: 'outreach', eventId: 123 };
      const changes = { checked_out_at: checkedOutAt, category: 'outreach', event_id: 123 };
      mockTx.returning.mockResolvedValueOnce([{ id: 1, ...inserted, ...changes }]);

      await expect(
        repository.updateRecordInTransaction(tx, 1, record.userId, updates),
      ).resolves.toEqual({
        ...record,
        ...updates,
        id: 1,
        checkedInAt: record.checkedInAt.toISOString(),
        checkedOutAt: checkedOutAt.toISOString(),
      });
      expect(mockTx.set).toHaveBeenCalledWith(changes);
    });

    it('only sets fields included in the update', async () => {
      mockTx.returning.mockResolvedValueOnce([
        { id: 1, ...inserted, checked_out_at: checkedOutAt },
      ]);
      await repository.updateRecordInTransaction(tx, 1, record.userId, { checkedOutAt });
      expect(mockTx.set).toHaveBeenCalledWith({ checked_out_at: checkedOutAt });
    });

    it('returns null if there is no row to update', async () => {
      mockTx.limit.mockResolvedValueOnce([]);
      await expect(repository.readLast(tx, record.userId)).resolves.toBeNull();
      expect(mockTx.update).not.toHaveBeenCalled();
    });

    it('errors when no row is returned from the update', async () => {
      mockTx.returning.mockResolvedValueOnce([]);
      await expect(
        repository.updateRecordInTransaction(tx, 1, record.userId, { checkedOutAt }),
      ).rejects.toThrow('not updated');
    });
  });

  describe('getUserIdByDiscordId', () => {
    it('returns the user ID for a Discord ID', async () => {
      const userId = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
      mockDb.limit.mockResolvedValueOnce([{ userId }]);

      const result = await repository.getUserIdByDiscordId('123456789012345678');

      expect(result.isOk()).toBe(true);
      expect(result._unsafeUnwrap()).toBe(userId);
    });

    it('errors when no linked account is found', async () => {
      mockDb.limit.mockResolvedValueOnce([]);

      const result = await repository.getUserIdByDiscordId('123456789012345678');

      expect(result.isErr()).toBe(true);
      expect(result._unsafeUnwrapErr()).toBeInstanceOf(Error);
    });
  });
});

describe('getRequirementStatus', () => {
  it('uses rookie experience even when legacy status says veteran', () => {
    expect(
      getRequirementStatus({
        role: 'student',
        student_experience: 'rookie',
        legacy_status: 'veteran',
      }),
    ).toBe('rookie');
  });

  it('uses veteran experience even when legacy status says rookie', () => {
    expect(
      getRequirementStatus({
        role: 'student_leader',
        student_experience: 'veteran',
        legacy_status: 'rookie',
      }),
    ).toBe('veteran');
  });

  it('uses mentor status for mentors despite a legacy student status', () => {
    expect(
      getRequirementStatus({
        role: 'mentor',
        student_experience: null,
        legacy_status: 'rookie',
      }),
    ).toBe('mentor');
  });

  it('uses mentor status for team admins despite a legacy student status', () => {
    expect(
      getRequirementStatus({
        role: 'team_admin',
        student_experience: null,
        legacy_status: 'veteran',
      }),
    ).toBe('mentor');
  });
});
