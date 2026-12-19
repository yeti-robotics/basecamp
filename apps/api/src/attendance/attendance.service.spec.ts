import { PgDialect } from 'drizzle-orm/pg-core';
import { errAsync, okAsync, ResultAsync } from 'neverthrow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccessService } from '../access/access.service.js';
import type { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import type { AttendanceRepository } from './attendance.repository.js';
import { AttendanceService } from './attendance.service.js';
import { AttendanceCodeService } from './attendance-code.service.js';

const discordId = '123456789012345678';
const targetDiscordId = '987654321098765432';
const userId = 'user-1';
const actorUserId = 'actor-1';

function makeAttendance(checkedInAt: Date, checkedOutAt: Date | null = null) {
  return {
    id: 1,
    userId,
    checkedInAt: checkedInAt.toISOString(),
    checkedOutAt: checkedOutAt?.toISOString() ?? null,
    category: 'meeting' as const,
    eventId: null,
  };
}

describe('AttendanceService', () => {
  const repository = {
    getLast: vi.fn(),
    getUserIdByDiscordId: vi.fn(),
    withUserTransition: vi.fn(),
    readLast: vi.fn(async (_tx: unknown, userId: string) => {
      const result = await repository.getLast(userId);
      if (result.isErr()) throw result.error;
      return result.value;
    }),
    createRecordInTransaction: vi.fn(),
    updateRecordInTransaction: vi.fn(),
  };

  const roster = { ensureCurrentMembership: vi.fn(), getOwnCurrent: vi.fn() };
  const membership = {
    state: 'active',
    removed_at: null,
    joined_at: new Date('2026-05-15'),
    started_at: new Date('2026-05-15'),
    ended_at: null,
  };
  const selectEligibility = vi.fn();
  const selectTransaction = vi.fn();
  const insertAudit = vi.fn();

  const codeService = {
    verify: vi.fn(),
  };

  const access = {
    isSuspended: vi.fn(),
  };

  const seasonAuthorization = {
    allows: vi.fn(),
  };

  let service: AttendanceService;
  const teamZone = vi.fn(() => 'UTC');

  beforeEach(() => {
    vi.clearAllMocks();
    teamZone.mockReturnValue('UTC');
    access.isSuspended.mockResolvedValue(false);
    seasonAuthorization.allows.mockResolvedValue(true);
    repository.getUserIdByDiscordId.mockReturnValue(okAsync(userId));
    repository.withUserTransition.mockImplementation((_userId, operation) => {
      const rows = selectEligibility();
      selectTransaction.mockImplementation(() => {
        const query = Object.assign(Promise.resolve(rows.shift() ?? []), {
          from: vi.fn(() => query),
          where: vi.fn(() => query),
          orderBy: vi.fn(() => query),
          limit: vi.fn(() => query),
        });
        return query;
      });
      const transaction = { select: selectTransaction, insert: () => ({ values: insertAudit }) };
      return ResultAsync.fromPromise(operation(transaction as never), (error) => error as Error);
    });
    selectEligibility.mockImplementation(() => [[{ banned: false }], [{ id: 1 }], [membership]]);
    roster.ensureCurrentMembership.mockResolvedValue(membership);
    roster.getOwnCurrent.mockResolvedValue(membership);

    service = new AttendanceService(
      repository as unknown as AttendanceRepository,
      { db: { select: () => ({ from: () => ({ limit: () => [] }) }) } } as never,
      codeService as unknown as AttendanceCodeService,
      access as unknown as AccessService,
      seasonAuthorization as unknown as SeasonAuthorizationService,
      roster as never,
      { get: teamZone } as never,
    );
  });

  describe('recordAttendance', () => {
    it('creates a record when the user has no open session', async () => {
      const checkedInAt = new Date('2026-10-15T14:00:00Z');

      repository.getLast.mockReturnValue(okAsync(null));
      repository.createRecordInTransaction.mockResolvedValue(makeAttendance(checkedInAt));

      const result = await service.recordAttendance(discordId, 'meeting', null, checkedInAt);

      expect(result.isOk()).toBe(true);
      expect(roster.ensureCurrentMembership).toHaveBeenCalledWith(userId, checkedInAt, undefined);
      expect(repository.createRecordInTransaction).toHaveBeenCalledWith(expect.anything(), {
        userId,
        checkedInAt,
        category: 'meeting',
        eventId: null,
      });
    });

    it('errors when the user already has a recent open session', async () => {
      vi.useFakeTimers();

      const checkedInAt = new Date('2026-10-15T14:00:00Z');
      vi.setSystemTime(checkedInAt);

      repository.getLast.mockReturnValue(okAsync(makeAttendance(new Date('2026-10-15T13:00:00Z'))));

      try {
        const result = await service.recordAttendance(discordId, 'meeting', null, checkedInAt);

        expect(result.isErr()).toBe(true);
        expect(result._unsafeUnwrapErr().message).toBe('User is already signed in');
        expect(repository.createRecordInTransaction).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      ['America/Los_Angeles', '2026-10-15T09:00:00Z', '2026-10-16T05:00:00Z'], // Still Oct 15 for the team.
      ['UTC', '2026-10-15T09:00:00Z', '2026-10-16T03:00:00Z'], // Exactly 18 hours.
    ])('in %s keeps a session from %s open at %s', async (zone, start, end) => {
      teamZone.mockReturnValue(zone);
      repository.getLast.mockReturnValue(okAsync(makeAttendance(new Date(start))));
      const result = await service.recordAttendance(discordId, 'meeting', null, new Date(end));
      expect(result._unsafeUnwrapErr().message).toBe('User is already signed in');
      expect(repository.updateRecordInTransaction).not.toHaveBeenCalled();
    });

    it('credits a stale open session and signs the user in', async () => {
      const checkedInAt = new Date('2026-10-15T14:00:00Z');
      const staleSignIn = new Date(checkedInAt.getTime() - 24 * 60 * 60 * 1000);
      const staleAttendance = makeAttendance(staleSignIn);
      const creditedAttendance = makeAttendance(
        staleSignIn,
        new Date(staleSignIn.getTime() + 90 * 60 * 1000),
      );

      repository.getLast
        .mockReturnValueOnce(okAsync(staleAttendance))
        .mockReturnValueOnce(okAsync(staleAttendance));
      repository.getUserIdByDiscordId.mockReturnValue(okAsync(userId));
      repository.updateRecordInTransaction.mockResolvedValue(creditedAttendance);
      repository.createRecordInTransaction.mockResolvedValue(makeAttendance(checkedInAt));

      const result = await service.recordAttendance(discordId, 'meeting', null, checkedInAt);

      expect(result.isOk()).toBe(true);
      expect(repository.updateRecordInTransaction).toHaveBeenCalledWith(
        expect.anything(),
        1,
        userId,
        {
          automaticCredit: true,
          checkedOutAt: new Date(staleSignIn.getTime() + 90 * 60 * 1000),
        },
        true,
      );
      expect(repository.createRecordInTransaction).toHaveBeenCalledWith(expect.anything(), {
        userId,
        checkedInAt,
        category: 'meeting',
        eventId: null,
      });
    });

    it('returns an error when ensuring the season membership fails', async () => {
      roster.ensureCurrentMembership.mockResolvedValueOnce(null);

      const result = await service.recordAttendance(discordId, 'meeting', null);

      expect(result.isErr()).toBe(true);
      expect(repository.getLast).not.toHaveBeenCalled();
      expect(repository.createRecordInTransaction).not.toHaveBeenCalled();
    });
  });

  describe('web attendance', () => {
    beforeEach(() => {
      codeService.verify.mockResolvedValue(true);
    });

    it('checks in the authenticated Basecamp user without looking up a Discord ID', async () => {
      repository.getLast.mockReturnValue(okAsync(null));
      repository.createRecordInTransaction.mockResolvedValue(makeAttendance(new Date()));

      const result = await service.signInForWebUser(userId, '0042');

      expect(result.isOk()).toBe(true);
      expect(codeService.verify).toHaveBeenCalledWith('0042');
      expect(roster.ensureCurrentMembership).toHaveBeenCalledWith(
        userId,
        expect.any(Date),
        undefined,
      );
      expect(repository.getUserIdByDiscordId).not.toHaveBeenCalled();
      expect(repository.createRecordInTransaction).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ userId, category: 'meeting', eventId: null }),
      );
    });

    it('rejects an invalid code before eligibility checks or writes', async () => {
      codeService.verify.mockResolvedValue(false);

      const result = await service.signInForWebUser(userId, '9999');

      expect(result._unsafeUnwrapErr().message).toBe('Invalid attendance code');
      expect(repository.getUserIdByDiscordId).not.toHaveBeenCalled();
      expect(roster.ensureCurrentMembership).not.toHaveBeenCalled();
      expect(repository.createRecordInTransaction).not.toHaveBeenCalled();
    });

    it('rejects a suspended or removed member before a web write', async () => {
      access.isSuspended.mockResolvedValueOnce(true);
      const suspended = await service.signInForWebUser(userId, '0042');
      roster.getOwnCurrent.mockResolvedValueOnce({ ...membership, state: 'removed' });
      const removed = await service.signOutForWebUser(userId, '0042');

      expect(suspended._unsafeUnwrapErr().message).toBe('Account is suspended');
      expect(removed._unsafeUnwrapErr().message).toBe('Season membership is removed');
      expect(repository.createRecordInTransaction).not.toHaveBeenCalled();
      expect(repository.updateRecordInTransaction).not.toHaveBeenCalled();
    });

    it.each([
      ['account suspended after preflight', [[{ banned: true }]], 'Account is suspended'],
      ['season ended after preflight', [[{ banned: false }], []], 'No active season membership'],
      [
        'no membership in the new current season',
        [[{ banned: false }], [{ id: 2 }], []],
        'No active season membership',
      ],
      [
        'membership removed after preflight',
        [[{ banned: false }], [{ id: 1 }], [{ ...membership, state: 'removed' }]],
        'Season membership is removed',
      ],
    ])('rejects %s inside the write transaction', async (_scenario, rows, message) => {
      selectEligibility.mockReturnValueOnce([...rows]);
      const result = await service.signInForWebUser(userId, '0042');

      expect(result._unsafeUnwrapErr().message).toBe(message);
      expect(selectTransaction).toHaveBeenCalledTimes(rows.length);
      expect(repository.readLast).not.toHaveBeenCalled();
      expect(repository.createRecordInTransaction).not.toHaveBeenCalled();
    });

    it('uses the same duplicate check for web sign-in', async () => {
      repository.getLast.mockReturnValue(okAsync(makeAttendance(new Date())));

      const result = await service.signInForWebUser(userId, '0042');

      expect(result._unsafeUnwrapErr().message).toBe('User is already signed in');
      expect(repository.createRecordInTransaction).not.toHaveBeenCalled();
    });

    it('signs out the authenticated user and reports the open session state', async () => {
      const open = makeAttendance(new Date());
      repository.getLast.mockReturnValue(okAsync(open));
      repository.updateRecordInTransaction.mockResolvedValue(
        makeAttendance(new Date(), new Date()),
      );

      const current = await service.currentSessionForWebUser(userId);
      const result = await service.signOutForWebUser(userId, '0042');

      expect(current._unsafeUnwrap()).toEqual({ checkedInAt: open.checkedInAt });
      expect(result.isOk()).toBe(true);
      expect(roster.ensureCurrentMembership).not.toHaveBeenCalled();
      expect(roster.getOwnCurrent).toHaveBeenCalledWith(userId, expect.any(Date));
      expect(repository.updateRecordInTransaction).toHaveBeenCalledWith(
        expect.anything(),
        1,
        userId,
        expect.objectContaining({ checkedOutAt: expect.any(Date) }),
        true,
      );
    });

    it('offers sign-in over a missing checkout and audits the previous visit', async () => {
      const start = new Date(Date.now() - 86400000);
      const previous = makeAttendance(start);
      const after = makeAttendance(start, new Date(+start + 5400000));
      repository.getLast.mockReturnValue(okAsync(previous));
      repository.updateRecordInTransaction.mockResolvedValue(after);
      repository.createRecordInTransaction.mockResolvedValue(makeAttendance(new Date()));
      expect((await service.currentSessionForWebUser(userId))._unsafeUnwrap()).toEqual({
        checkedInAt: null,
        missingSignOut: true,
      });
      expect((await service.signInForWebUser(userId, '0042')).isOk()).toBe(true);
      expect(repository.createRecordInTransaction).toHaveBeenCalledOnce();
      expect(insertAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          actor_user_id: userId,
          action: 'stale_session_credited',
          before: previous,
          after,
          reason: expect.stringContaining('member sign-in'),
        }),
      );
    });

    it('applies the missed-checkout credit when the member closes a stale web session', async () => {
      const checkedInAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const creditedAt = new Date(checkedInAt.getTime() + 90 * 60 * 1000);
      repository.getLast.mockReturnValue(okAsync(makeAttendance(checkedInAt)));
      repository.updateRecordInTransaction.mockResolvedValue(
        makeAttendance(checkedInAt, creditedAt),
      );

      expect((await service.signOutForWebUser(userId, '0042')).isOk()).toBe(true);
      expect(insertAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          actor_user_id: userId,
          action: 'stale_session_credited',
          reason: expect.stringContaining('member sign-out'),
        }),
      );
      expect(repository.updateRecordInTransaction).toHaveBeenCalledWith(
        expect.anything(),
        1,
        userId,
        { checkedOutAt: creditedAt, automaticCredit: true },
        true,
      );
    });
  });

  describe('mentor attendance operations', () => {
    it('records distinct mentors for the check-in and checkout of one session', async () => {
      const checkoutActorId = 'actor-2';
      const checkedIn = makeAttendance(new Date());
      const checkedOut = { ...checkedIn, checkedOutAt: new Date().toISOString() };
      repository.getUserIdByDiscordId
        .mockReturnValueOnce(okAsync(actorUserId))
        .mockReturnValueOnce(okAsync(userId))
        .mockReturnValueOnce(okAsync(checkoutActorId))
        .mockReturnValueOnce(okAsync(userId));
      repository.getLast.mockReturnValueOnce(okAsync(null)).mockReturnValueOnce(okAsync(checkedIn));
      repository.createRecordInTransaction.mockResolvedValue(checkedIn);
      repository.updateRecordInTransaction.mockResolvedValue(checkedOut);

      expect((await service.signInForMember(discordId, targetDiscordId)).isOk()).toBe(true);
      expect((await service.signOutForMember('222222222222222222', targetDiscordId)).isOk()).toBe(
        true,
      );

      expect(insertAudit).toHaveBeenCalledTimes(2);
      expect(insertAudit).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          attendance_id: checkedIn.id,
          actor_user_id: actorUserId,
          subject_user_id: userId,
          action: 'mentor_signed_in',
          before: null,
          after: checkedIn,
        }),
      );
      expect(insertAudit).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          attendance_id: checkedIn.id,
          actor_user_id: checkoutActorId,
          subject_user_id: userId,
          action: 'mentor_signed_out',
          before: checkedIn,
          after: checkedOut,
        }),
      );
    });

    it('attributes a stale-session credit to the mentor who starts the next session', async () => {
      const previous = makeAttendance(new Date(Date.now() - 24 * 60 * 60 * 1000));
      const credited = { ...previous, checkedOutAt: new Date().toISOString() };
      const next = { ...makeAttendance(new Date()), id: 2 };
      repository.getUserIdByDiscordId
        .mockReturnValueOnce(okAsync(actorUserId))
        .mockReturnValueOnce(okAsync(userId));
      repository.getLast.mockReturnValue(okAsync(previous));
      repository.updateRecordInTransaction.mockResolvedValue(credited);
      repository.createRecordInTransaction.mockResolvedValue(next);

      expect((await service.signInForMember(discordId, targetDiscordId)).isOk()).toBe(true);

      expect(insertAudit).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          attendance_id: previous.id,
          actor_user_id: actorUserId,
          action: 'stale_session_credited',
          before: previous,
          after: credited,
        }),
      );
      expect(insertAudit).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ attendance_id: next.id, action: 'mentor_signed_in' }),
      );
    });

    it('returns an error when the mentor sign-out audit fails inside the transaction', async () => {
      const checkedIn = makeAttendance(new Date());
      repository.getLast.mockReturnValue(okAsync(checkedIn));
      repository.updateRecordInTransaction.mockResolvedValue({
        ...checkedIn,
        checkedOutAt: new Date().toISOString(),
      });
      insertAudit.mockRejectedValueOnce(new Error('Audit write failed'));

      const result = await service.signOutForMember(discordId, targetDiscordId);

      expect(result._unsafeUnwrapErr().message).toBe('Audit write failed');
    });

    it('returns an error when the audit write fails inside the attendance transaction', async () => {
      repository.getLast.mockReturnValue(okAsync(null));
      repository.createRecordInTransaction.mockResolvedValue(makeAttendance(new Date()));
      insertAudit.mockRejectedValueOnce(new Error('Audit write failed'));

      const result = await service.signInForMember(discordId, targetDiscordId);

      expect(result._unsafeUnwrapErr().message).toBe('Audit write failed');
    });

    it('applies the automatic credit when a mentor signs out a stale session', async () => {
      const checkedInAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
      repository.getUserIdByDiscordId
        .mockReturnValueOnce(okAsync(actorUserId))
        .mockReturnValueOnce(okAsync(userId));
      repository.getLast.mockReturnValue(okAsync(makeAttendance(checkedInAt)));
      repository.updateRecordInTransaction.mockResolvedValue(
        makeAttendance(checkedInAt, new Date()),
      );
      expect((await service.signOutForMember(discordId, targetDiscordId)).isOk()).toBe(true);
      expect(repository.updateRecordInTransaction.mock.calls[0][3]).toEqual({
        checkedOutAt: new Date(+checkedInAt + 90 * 60000),
        automaticCredit: true,
      });
      expect(insertAudit).toHaveBeenCalledWith(
        expect.objectContaining({ actor_user_id: actorUserId, action: 'stale_session_credited' }),
      );
    });

    it('rejects a user without mentor or Team Admin access', async () => {
      repository.getUserIdByDiscordId.mockReturnValue(okAsync(actorUserId));
      seasonAuthorization.allows.mockResolvedValue(false);
      const result = await service.signInForMember(discordId, targetDiscordId);

      expect(result.isErr()).toBe(true);
      expect(result._unsafeUnwrapErr().message).toBe('Not authorized to manage attendance');
      expect(repository.withUserTransition).not.toHaveBeenCalled();
    });

    it('rejects a suspended mentor', async () => {
      repository.getUserIdByDiscordId.mockReturnValue(okAsync(actorUserId));
      access.isSuspended.mockResolvedValue(true);
      const result = await service.signInForMember(discordId, targetDiscordId);

      expect(result.isErr()).toBe(true);
      expect(result._unsafeUnwrapErr().message).toBe('Not authorized to manage attendance');
      expect(repository.withUserTransition).not.toHaveBeenCalled();
    });
  });

  describe('resolveActiveDiscordUserId', () => {
    it('returns the Basecamp user ID for an active linked Discord account', async () => {
      const result = await service.resolveActiveDiscordUserId(discordId);

      expect(result._unsafeUnwrap()).toBe(userId);
      expect(repository.getUserIdByDiscordId).toHaveBeenCalledWith(discordId);
      expect(access.isSuspended).toHaveBeenCalledWith(userId);
    });

    it('rejects suspended users', async () => {
      access.isSuspended.mockResolvedValue(true);

      const result = await service.resolveActiveDiscordUserId(discordId);

      expect(result._unsafeUnwrapErr().message).toBe('Account is suspended');
    });

    it('fails closed if the suspension check fails', async () => {
      access.isSuspended.mockRejectedValue(new Error('Access check failed'));

      const result = await service.resolveActiveDiscordUserId(discordId);

      expect(result._unsafeUnwrapErr().message).toBe('Access check failed');
    });

    it('returns lookup failures before checking suspension', async () => {
      repository.getUserIdByDiscordId.mockReturnValueOnce(errAsync(new Error('User not found')));

      const result = await service.resolveActiveDiscordUserId(discordId);

      expect(result._unsafeUnwrapErr().message).toBe('User not found');
      expect(access.isSuspended).not.toHaveBeenCalled();
    });
  });

  describe('signOutWithCode', () => {
    beforeEach(() => {
      codeService.verify.mockResolvedValue(true);
    });

    it('credits 1.5 hours for a stale session, like web check-out', async () => {
      const checkedInAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const creditedAt = new Date(checkedInAt.getTime() + 90 * 60 * 1000);
      repository.getLast.mockReturnValue(okAsync(makeAttendance(checkedInAt)));
      repository.updateRecordInTransaction.mockResolvedValue(
        makeAttendance(checkedInAt, creditedAt),
      );

      expect((await service.signOutWithCode(discordId, '0042')).isOk()).toBe(true);
      expect(repository.updateRecordInTransaction).toHaveBeenCalledWith(
        expect.anything(),
        1,
        userId,
        { checkedOutAt: creditedAt, automaticCredit: true },
        true,
      );
    });

    it('records the real time for a session from the same day', async () => {
      const checkedInAt = new Date(Date.now() - 60 * 60 * 1000);
      repository.getLast.mockReturnValue(okAsync(makeAttendance(checkedInAt)));
      repository.updateRecordInTransaction.mockResolvedValue(
        makeAttendance(checkedInAt, new Date()),
      );
      const before = Date.now();

      expect((await service.signOutWithCode(discordId, '0042')).isOk()).toBe(true);

      const [, , , updates] = repository.updateRecordInTransaction.mock.calls[0];
      expect(updates.checkedOutAt.getTime()).toBeGreaterThanOrEqual(before);
    });
  });

  describe('signInWithCode', () => {
    const actor = { discordId, name: 'Member', guildId: '100000000000000001' };

    it('does not create an account on lookup failure', async () => {
      codeService.verify.mockResolvedValue(true);
      repository.getUserIdByDiscordId.mockReturnValueOnce(
        errAsync(new Error('database unavailable')),
      );
      const result = await service.signInWithCode(actor, '0042');
      expect(result._unsafeUnwrapErr().message).toBe('database unavailable');
      expect(repository.withUserTransition).not.toHaveBeenCalled();
    });

    it.each(['suspended', 'removed'])('does not re-enroll a %s member', async (reason) => {
      codeService.verify.mockResolvedValue(true);
      if (reason === 'suspended') access.isSuspended.mockResolvedValueOnce(true);
      else
        roster.ensureCurrentMembership.mockResolvedValueOnce({ ...membership, state: 'removed' });
      const result = await service.signInWithCode(actor, '0042');
      expect(result.isErr()).toBe(true);
      expect(repository.withUserTransition).not.toHaveBeenCalled();
    });

    it('rejects an invalid code without recording attendance', async () => {
      codeService.verify.mockResolvedValue(false);

      const result = await service.signInWithCode(actor, 'bad-code');

      expect(result.isErr()).toBe(true);
      expect(result._unsafeUnwrapErr().message).toBe('Invalid attendance code');
      expect(repository.getUserIdByDiscordId).not.toHaveBeenCalled();
      expect(roster.ensureCurrentMembership).not.toHaveBeenCalled();
    });
  });
});

describe('AttendanceService.getLeaderboardForDiscordUser', () => {
  const now = new Date('2026-11-09T23:00:00.000Z');
  const season = {
    id: 1,
    name: '2026–27',
    started_at: new Date('2026-05-15T04:00:00.000Z'),
    ended_at: new Date('2027-05-15T03:59:59.000Z'),
  };
  const repository = { getUserIdByDiscordId: vi.fn() };
  const access = { isSuspended: vi.fn() };
  const authorization = { allows: vi.fn() };
  const db = { select: vi.fn() };

  function query(rows: unknown[]) {
    const builder = Object.assign(Promise.resolve(rows), {
      from: vi.fn(() => builder),
      innerJoin: vi.fn(() => builder),
      leftJoin: vi.fn(() => builder),
      where: vi.fn((_condition: unknown) => builder),
      orderBy: vi.fn(() => builder),
      limit: vi.fn(() => builder),
    });
    return builder;
  }

  function makeService() {
    return new AttendanceService(
      repository as never,
      { db } as never,
      {} as never,
      access as never,
      authorization as never,
      {} as never,
      { get: vi.fn(() => 'UTC') } as never,
    );
  }

  function record(
    userId: string,
    name: string,
    hours: number,
    preferredName: string | null = null,
    checkedInAt = new Date('2026-11-01T12:00:00.000Z'),
  ) {
    return {
      id: 1,
      userId,
      name,
      preferredName,
      category: 'meeting' as const,
      checkedInAt,
      checkedOutAt: new Date(checkedInAt.getTime() + hours * 3_600_000) as Date | null,
    };
  }

  function mockQueries(rows: unknown[]) {
    const recordsQuery = query(rows);
    db.select.mockReturnValueOnce(query([season])).mockReturnValueOnce(recordsQuery);
    return recordsQuery;
  }

  beforeEach(() => {
    vi.resetAllMocks();
    repository.getUserIdByDiscordId.mockReturnValue(okAsync(actorUserId));
    access.isSuspended.mockResolvedValue(false);
    authorization.allows.mockResolvedValue(true);
  });

  it('rejects unlinked Discord identities before querying attendance', async () => {
    repository.getUserIdByDiscordId.mockReturnValue(errAsync(new Error('User not found')));
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrapErr().message).toBe('User not found');
    expect(db.select).not.toHaveBeenCalled();
  });

  it('rejects callers without attendance management permissions', async () => {
    authorization.allows.mockResolvedValue(false);
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrapErr().message).toBe('Not authorized to manage attendance');
    expect(authorization.allows).toHaveBeenCalledWith(actorUserId, 'attendance.manage');
    expect(db.select).not.toHaveBeenCalled();
  });

  it('rejects suspended attendance managers', async () => {
    access.isSuspended.mockResolvedValue(true);
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrapErr().message).toBe('Not authorized to manage attendance');
    expect(access.isSuspended).toHaveBeenCalledWith(actorUserId);
    expect(db.select).not.toHaveBeenCalled();
  });

  it('returns no entries when no season is active', async () => {
    db.select.mockReturnValueOnce(query([]));
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrap()).toEqual({ season: null, entries: [] });
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it('returns an empty leaderboard when there are no qualifying records', async () => {
    mockQueries([]);
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrap()).toEqual({
      season: { id: season.id, name: season.name },
      entries: [],
    });
  });

  it('aggregates sessions by persistent user ID, not display name', async () => {
    mockQueries([
      record('student-1', 'Discord name', 3, ' Ada '),
      record('student-1', 'Discord name', 2.5, ' Ada ', new Date('2026-11-01T15:00:00.000Z')),
      record('student-2', 'Ada', 4, ' '),
    ]);
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrap().entries).toEqual([
      { rank: 1, name: 'Ada', hours: 5.5 },
      { rank: 2, name: 'Ada', hours: 4 },
    ]);
    expect(db.select).toHaveBeenCalledTimes(2);
  });

  it('returns at most five entries, sorted by hours with shared ranks for ties', async () => {
    mockQueries([
      record('a', 'Zoe', 8),
      record('b', 'Ada', 8),
      record('c', 'Grace', 7),
      record('d', 'Sam', 6),
      record('e', 'Alex', 5),
      record('f', 'Taylor', 4),
    ]);
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrap().entries).toEqual([
      { rank: 1, name: 'Ada', hours: 8 },
      { rank: 1, name: 'Zoe', hours: 8 },
      { rank: 3, name: 'Grace', hours: 7 },
      { rank: 4, name: 'Sam', hours: 6 },
      { rank: 5, name: 'Alex', hours: 5 },
    ]);
  });

  it('clips hours to the season start and current time and ignores open sessions', async () => {
    mockQueries([
      {
        ...record('a', 'Ada', 0),
        checkedInAt: new Date('2026-05-15T03:00:00.000Z'),
        checkedOutAt: new Date('2026-05-15T05:00:00.000Z'),
      },
      {
        ...record('a', 'Ada', 0),
        checkedInAt: new Date('2026-11-09T21:30:00.000Z'),
        checkedOutAt: new Date('2026-11-10T01:00:00.000Z'),
      },
      { ...record('b', 'Grace', 0), checkedOutAt: null },
      record('c', 'Sam', 0),
    ]);
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrap().entries).toEqual([{ rank: 1, name: 'Ada', hours: 2.5 }]);
  });

  it('rounds totals to two decimals after summing sessions', async () => {
    mockQueries([
      record('a', 'Ada', 1.234),
      record('a', 'Ada', 1.234, null, new Date('2026-11-01T13:14:02.400Z')),
    ]);
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrap().entries).toEqual([{ rank: 1, name: 'Ada', hours: 2.47 }]);
  });

  it('queries only eligible current-season student meeting records', async () => {
    const recordsQuery = mockQueries([]);
    await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(recordsQuery.innerJoin).toHaveBeenCalledTimes(2);
    expect(recordsQuery.leftJoin).toHaveBeenCalledTimes(1);
    const condition = recordsQuery.where.mock.calls[0]?.[0];
    const compiled = new PgDialect().sqlToQuery(
      condition as Parameters<PgDialect['sqlToQuery']>[0],
    );
    expect(compiled.sql).toContain('"season_memberships"."season_id"');
    expect(compiled.sql).toContain('"season_memberships"."state"');
    expect(compiled.sql).toContain('"season_memberships"."role"');
    expect(compiled.sql).toContain('"user"."banned"');
    expect(compiled.sql).toContain('"attendance"."category"');
    expect(compiled.sql).toContain('"attendance"."checked_out_at"');
    expect(compiled.params).toEqual(
      expect.arrayContaining([season.id, 'active', 'student', 'student_leader', false, 'meeting']),
    );
  });

  it('returns database failures as errors', async () => {
    db.select.mockImplementationOnce(() => {
      throw new Error('Database unavailable');
    });
    const result = await makeService().getLeaderboardForDiscordUser(discordId, now);

    expect(result._unsafeUnwrapErr().message).toBe('Database unavailable');
  });
});
