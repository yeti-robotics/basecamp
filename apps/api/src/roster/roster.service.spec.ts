import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDatabase } from '../database/database.service.js';
import { ensureSeasonMembership } from '../seasons/ensure-season-membership.js';
import { RosterService } from './roster.service.js';

vi.mock('../auth/team-admission.js', () => ({
  teamSeasonAdmission: (_db: unknown, guild: unknown) => guild,
}));

const currentSeason = { id: 4, name: '2027–28', startsOn: '2027-05-15', endsOn: '2028-05-14' };
const userId = 'member-1';
const discordId = '123456789012345678';
const admission = { verifyLinked: vi.fn() };
const access = { assertEffectiveAdminRemains: vi.fn(), assertTeamAdmin: vi.fn() };
const database = { transaction: vi.fn(), select: vi.fn(), update: vi.fn() };

function builder(rows: unknown[]) {
  const query = {
    from: vi.fn(() => query),
    innerJoin: vi.fn(() => query),
    where: vi.fn(() => query),
    orderBy: vi.fn(() => query),
    for: vi.fn(() => query),
    limit: vi.fn().mockResolvedValue(rows),
  };
  return query;
}

function membership(overrides: Record<string, unknown> = {}) {
  return {
    id: 15,
    season_id: currentSeason.id,
    user_id: userId,
    role: 'student',
    student_experience: 'rookie',
    state: 'active',
    joined_at: new Date('2027-05-15T12:00:00.000Z'),
    removed_at: null,
    legacy_status: null,
    started_at: new Date('2027-05-15T12:00:00.000Z'),
    ended_at: null,
    status_override: null,
    ...overrides,
  };
}

function makeService() {
  return new RosterService(
    { db: database } as never,
    new ConfigService({ BASECAMP_TIME_ZONE: 'America/Los_Angeles' }),
    admission as never,
    access as never,
  );
}

function setupTransaction(
  queries: unknown[][],
  inserted: unknown[] = [membership()],
  {
    seasons = [currentSeason],
    banned = false,
    bannedAfterAdmission = false,
    preflight = queries.slice(0, 2),
    seasonsAfterAdmission = seasons,
  } = {},
) {
  const reads = [seasonsAfterAdmission, [{ banned: bannedAfterAdmission }], ...queries];
  for (const rows of [seasons, [{ banned }], ...preflight]) {
    database.select.mockReturnValueOnce(builder(rows));
  }
  const insertValues = vi.fn().mockReturnValue({
    onConflictDoNothing: vi
      .fn()
      .mockReturnValue({ returning: vi.fn().mockResolvedValue(inserted) }),
  });
  const tx = {
    execute: vi.fn().mockResolvedValue(undefined),
    select: vi.fn(() => builder(reads.shift() ?? [])),
    insert: vi.fn(() => ({ values: insertValues })),
  };
  database.transaction.mockImplementation(async (callback: (transaction: typeof tx) => unknown) =>
    callback(tx),
  );
  return { tx, insertValues };
}

function setupMutationTransaction(queries: unknown[][], updated = membership()) {
  const updateSet = vi.fn().mockReturnValue({
    where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([updated]) }),
  });
  const insertValues = vi.fn().mockResolvedValue(undefined);
  const tx = {
    execute: vi.fn().mockResolvedValue(undefined),
    select: vi.fn(() => builder(queries.shift() ?? [])),
    update: vi.fn(() => ({ set: updateSet })),
    insert: vi.fn(() => ({ values: insertValues })),
  };
  database.transaction.mockImplementation(async (callback: (transaction: typeof tx) => unknown) =>
    callback(tx),
  );
  return { tx, updateSet, insertValues };
}

describe('RosterService', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    database.select.mockReturnValue(builder([currentSeason]));
    admission.verifyLinked.mockResolvedValue('allowed');
    access.assertEffectiveAdminRemains.mockResolvedValue(undefined);
    access.assertTeamAdmin.mockResolvedValue(undefined);
  });

  it('returns the authenticated member profile', async () => {
    database.select.mockReturnValue(builder([{ name: 'Alex Member', preferredName: null }]));
    await expect(makeService().profile(userId)).resolves.toEqual({
      name: 'Alex Member',
      preferredName: null,
    });
  });

  it('normalizes and saves a preferred name for the authenticated member', async () => {
    const returning = vi
      .fn()
      .mockResolvedValue([{ name: 'Alex Member', preferredName: 'Sam Rivers' }]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    database.update.mockReturnValue({ set });

    await expect(makeService().setPreferredName(userId, '  Sam  ', ' Rivers  ')).resolves.toEqual({
      name: 'Alex Member',
      preferredName: 'Sam Rivers',
    });
    expect(set).toHaveBeenCalledWith({
      firstName: 'Sam',
      lastName: 'Rivers',
      preferredName: 'Sam Rivers',
    });
    expect(where).toHaveBeenCalledOnce();
  });

  it.each([
    [' ', 'Lee'],
    ['Sam', '  '],
    ['Sam Lee', undefined],
    [42, 'Lee'],
    ['a'.repeat(79), 'B'],
  ])('rejects invalid name parts %s / %s before writing', async (first, last) => {
    await expect(makeService().setPreferredName(userId, first, last)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(database.update).not.toHaveBeenCalled();
  });

  it('returns null without a current season and does not check Discord or write', async () => {
    const { tx } = setupTransaction([], [], {
      seasons: [],
    });
    await expect(makeService().ensureCurrentMembership(userId, new Date())).resolves.toBeNull();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(admission.verifyLinked).not.toHaveBeenCalled();
  });

  it('requires a linked identity before attempting verification', async () => {
    setupTransaction([[], []]);
    await expect(makeService().ensureCurrentMembership(userId, new Date())).rejects.toMatchObject({
      status: 403,
    });
    expect(admission.verifyLinked).not.toHaveBeenCalled();
    expect(database.transaction).not.toHaveBeenCalled();
  });

  it('rejects a different identity linked during verification', async () => {
    const { tx } = setupTransaction([[], [{ discordId: '987654321098765432' }]], [], {
      preflight: [[], [{ discordId }]],
    });
    await expect(makeService().ensureCurrentMembership(userId, new Date())).rejects.toMatchObject({
      status: 403,
    });
    expect(admission.verifyLinked).toHaveBeenCalledWith(userId, discordId, undefined);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('joins and audits only the season current after verification', async () => {
    const next = { id: 5, name: '2028–29', startsOn: '2028-05-15', endsOn: '2029-05-14' };
    const { insertValues } = setupTransaction(
      [[], [{ discordId }], [], []],
      [membership({ season_id: next.id })],
      {
        seasonsAfterAdmission: [next],
      },
    );
    await makeService().ensureCurrentMembership(userId, new Date('2028-05-15T07:00:00Z'));
    expect(insertValues.mock.calls).toEqual([
      [expect.objectContaining({ user_id: userId, season_id: next.id })],
      [
        expect.objectContaining({
          subject_user_id: userId,
          season_id: next.id,
          action: 'member_joined',
        }),
      ],
    ]);
  });

  it('can join with a local admission rule and no linked account', async () => {
    const { tx, insertValues } = setupTransaction([[], [], []], [membership()], {
      preflight: [[]],
    });
    const recheck = vi.fn().mockResolvedValue(undefined);
    const admit = vi.fn().mockResolvedValue({ recheck });
    const joined = await ensureSeasonMembership(
      database as unknown as AppDatabase,
      admit,
      userId,
      new Date('2027-06-01T12:00:00Z'),
      'America/Los_Angeles',
    );
    expect(admit).toHaveBeenCalledWith(userId);
    expect(recheck).toHaveBeenCalledWith(tx);
    expect(joined).toEqual(membership());
    expect(insertValues).toHaveBeenCalledTimes(2);
  });

  it('creates a new member as Student/Rookie after verifying their linked Discord identity', async () => {
    const { tx, insertValues } = setupTransaction([[], [{ discordId }], []]);
    await makeService().ensureCurrentMembership(userId, new Date('2027-06-01T12:00:00Z'));
    expect(admission.verifyLinked).toHaveBeenCalledWith(userId, discordId, undefined);
    expect(tx.execute).toHaveBeenCalledTimes(2);
    expect(tx.insert).toHaveBeenCalledTimes(2);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        season_id: currentSeason.id,
        user_id: userId,
        role: 'student',
        student_experience: 'rookie',
        state: 'active',
      }),
    );
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ actor_user_id: userId, action: 'member_joined' }),
    );
  });

  it('carries a returning Student Leader and promotes an immediately prior Rookie to Veteran', async () => {
    const prior = {
      seasonId: 3,
      role: 'student_leader',
      studentExperience: 'rookie',
      state: 'active',
    };
    const { insertValues } = setupTransaction([
      [],
      [{ discordId }],
      [{ id: prior.seasonId }],
      [prior],
    ]);
    await makeService().ensureCurrentMembership(userId, new Date());
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'student_leader',
        student_experience: 'veteran',
        leadership_at_start: true,
      }),
    );
  });

  it('keeps a Rookie when their latest membership skipped the immediately previous season', async () => {
    const { insertValues } = setupTransaction([
      [],
      [{ discordId }],
      [{ id: 5 }],
      [{ seasonId: 3, role: 'student', studentExperience: 'rookie', state: 'active' }],
    ]);
    await makeService().ensureCurrentMembership(userId, new Date());
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'student', student_experience: 'rookie' }),
    );
  });

  it('starts as Student/Rookie when the most recent prior membership was removed', async () => {
    const { insertValues } = setupTransaction([
      [],
      [{ discordId }],
      [{ id: 3 }],
      [{ seasonId: 3, role: 'team_admin', studentExperience: null, state: 'removed' }],
    ]);
    await makeService().ensureCurrentMembership(userId, new Date());
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'student', student_experience: 'rookie' }),
    );
  });

  it.each(['active', 'removed'])(
    'keeps an existing %s membership and its assignment',
    async (state) => {
      const corrected = membership({
        role: 'student_leader',
        student_experience: 'veteran',
        state,
      });
      const { tx } = setupTransaction([[corrected]]);
      await expect(makeService().ensureCurrentMembership(userId, new Date())).resolves.toEqual(
        corrected,
      );
      expect(admission.verifyLinked).not.toHaveBeenCalled();
      expect(tx.insert).not.toHaveBeenCalled();
    },
  );

  it.each(['mentor', 'team_admin'] as const)(
    'carries a returning %s without student experience',
    async (role) => {
      const { insertValues } = setupTransaction([
        [],
        [{ discordId }],
        [{ id: 3 }],
        [{ seasonId: 2, role, studentExperience: null, state: 'active' }],
      ]);
      await makeService().ensureCurrentMembership(userId, new Date());
      expect(insertValues).toHaveBeenCalledWith(
        expect.objectContaining({ role, student_experience: null, state: 'active' }),
      );
    },
  );

  it('rejects a suspended user before admission or membership writes', async () => {
    const { tx } = setupTransaction([], [], {
      banned: true,
    });
    await expect(makeService().ensureCurrentMembership(userId, new Date())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(admission.verifyLinked).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('checks for suspension again before committing enrollment', async () => {
    const { tx } = setupTransaction([[], [{ discordId }]], [], {
      bannedAfterAdmission: true,
    });
    await expect(makeService().ensureCurrentMembership(userId, new Date())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(admission.verifyLinked).toHaveBeenCalledOnce();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('keeps an existing membership readable during an admission outage', async () => {
    const existing = membership();
    admission.verifyLinked.mockResolvedValue('unavailable');
    setupTransaction([[existing]]);

    await expect(makeService().ensureCurrentMembership(userId, new Date())).resolves.toEqual(
      existing,
    );
    expect(admission.verifyLinked).not.toHaveBeenCalled();
  });

  it('returns the winner when another request inserts the same season membership first', async () => {
    const winner = membership({ role: 'student_leader', student_experience: 'veteran' });
    const { tx } = setupTransaction([[], [{ discordId }], [], [], [winner]], []);
    await expect(makeService().ensureCurrentMembership(userId, new Date())).resolves.toEqual(
      winner,
    );
    expect(tx.insert).toHaveBeenCalledOnce();
  });

  it('does not insert or audit twice when enrollment finishes during admission verification', async () => {
    const winner = membership();
    const { tx } = setupTransaction([[winner]], [], { preflight: [[], [{ discordId }]] });

    await expect(makeService().ensureCurrentMembership(userId, new Date())).resolves.toEqual(
      winner,
    );
    expect(admission.verifyLinked).toHaveBeenCalledOnce();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('returns only the signed-in user membership for the current season', async () => {
    const own = membership();
    database.select
      .mockReturnValueOnce(builder([{ id: currentSeason.id }]))
      .mockReturnValueOnce(builder([own]));
    await expect(makeService().getOwnCurrent(userId, new Date())).resolves.toEqual(own);
  });

  it('allows a Mentor correction without student experience and records before/after audit', async () => {
    const before = membership({ role: 'student', student_experience: 'veteran' });
    const updated = membership({ role: 'mentor', student_experience: null });
    const { tx, updateSet, insertValues } = setupMutationTransaction(
      [[{ id: currentSeason.id }], [before]],
      updated,
    );
    await expect(
      makeService().updateCurrentMember(
        15,
        { role: 'mentor' },
        'admin-1',
        new Date('2027-10-01T12:00:00Z'),
      ),
    ).resolves.toEqual(updated);
    expect(updateSet).toHaveBeenCalledWith({ role: 'mentor', student_experience: null });
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        actor_user_id: 'admin-1',
        subject_user_id: userId,
        action: 'membership_updated',
        before: expect.objectContaining({ role: 'student', studentExperience: 'veteran' }),
        after: expect.objectContaining({ role: 'mentor', studentExperience: null }),
      }),
    );
    expect(tx.execute).toHaveBeenCalledOnce();
    expect(access.assertTeamAdmin).toHaveBeenCalledWith(
      tx,
      'admin-1',
      new Date('2027-10-01T12:00:00Z'),
    );
  });

  it.each([true, false])(
    'records an explicit season-start leadership correction to %s',
    async (leadershipAtStart) => {
      const before = membership({
        role: 'student_leader',
        leadership_at_start: !leadershipAtStart,
      });
      const updated = membership({
        role: 'student_leader',
        leadership_at_start: leadershipAtStart,
      });
      const { updateSet, insertValues } = setupMutationTransaction(
        [[currentSeason], [before]],
        updated,
      );
      await makeService().updateCurrentMember(
        15,
        { role: 'student_leader', studentExperience: 'rookie', leadershipAtStart },
        'admin-1',
      );
      expect(updateSet).toHaveBeenCalledWith(
        expect.objectContaining({ leadership_at_start: leadershipAtStart }),
      );
      expect(insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          actor_user_id: 'admin-1',
          before: expect.objectContaining({ leadershipAtStart: !leadershipAtStart }),
          after: expect.objectContaining({ leadershipAtStart }),
        }),
      );
    },
  );

  it('preserves the starting classification during an ordinary promotion', async () => {
    const { updateSet } = setupMutationTransaction([
      [currentSeason],
      [membership({ leadership_at_start: false })],
    ]);
    await makeService().updateCurrentMember(
      15,
      { role: 'student_leader', studentExperience: 'rookie' },
      'admin-1',
    );
    expect(updateSet).toHaveBeenCalledWith({
      role: 'student_leader',
      student_experience: 'rookie',
    });
  });

  it('rejects non-boolean, non-student and historical leadership corrections', async () => {
    const service = makeService();
    const correction = {
      role: 'student',
      studentExperience: 'rookie',
      leadershipAtStart: true,
    } as const;
    await expect(
      service.updateCurrentMember(
        15,
        { ...correction, leadershipAtStart: 'false' as never },
        'admin-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.updateCurrentMember(15, { role: 'mentor', leadershipAtStart: true }, 'admin-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateSeasonMember(3, 15, correction, 'admin-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(database.transaction).not.toHaveBeenCalled();
  });

  it('requires experience for student roles and protects the last effective admin', async () => {
    const service = makeService();
    await expect(
      service.updateCurrentMember(15, { role: 'student' }, 'admin-1', new Date()),
    ).rejects.toBeInstanceOf(BadRequestException);

    const before = membership({ role: 'team_admin', student_experience: null });
    const { tx, insertValues } = setupMutationTransaction(
      [[{ id: currentSeason.id }], [before]],
      membership({ role: 'student', student_experience: 'rookie' }),
    );
    access.assertEffectiveAdminRemains.mockRejectedValueOnce(new ConflictException());
    await expect(
      makeService().updateCurrentMember(
        15,
        { role: 'student', studentExperience: 'rookie' },
        'admin-1',
        new Date('2027-10-01T12:00:00Z'),
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.update).toHaveBeenCalledOnce();
    expect(insertValues).not.toHaveBeenCalled();
  });

  it('removes and restores only the current season membership with audit records', async () => {
    const before = membership();
    const removed = membership({ state: 'removed', removed_at: new Date(), ended_at: new Date() });
    const first = setupMutationTransaction([[{ id: currentSeason.id }], [before]], removed);
    await expect(
      makeService().removeCurrentMember(15, 'admin-1', 'No longer attending', new Date()),
    ).resolves.toEqual(removed);
    expect(first.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        state: 'removed',
        removed_at: expect.any(Date),
        ended_at: expect.any(Date),
      }),
    );
    expect(first.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'membership_removed', reason: 'No longer attending' }),
    );

    const restored = membership();
    const second = setupMutationTransaction([[{ id: currentSeason.id }], [removed]], restored);
    await expect(makeService().restoreCurrentMember(15, 'admin-1', new Date())).resolves.toEqual(
      restored,
    );
    expect(second.updateSet).toHaveBeenCalledWith({
      state: 'active',
      removed_at: null,
      ended_at: null,
    });
    expect(second.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'membership_restored' }),
    );
  });

  it('rejects an invalid removal reason before requesting a transaction', async () => {
    await expect(
      makeService().removeCurrentMember(15, 'admin-1', 1 as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(database.transaction).not.toHaveBeenCalled();
  });

  it.each(['active', 'removed'])(
    'does not write or audit an already %s membership',
    async (state) => {
      const before = membership({ state });
      const { tx } = setupMutationTransaction([[currentSeason], [before]]);
      const service = makeService();
      const result =
        state === 'active'
          ? await service.restoreCurrentMember(15, 'admin-1')
          : await service.removeCurrentMember(15, 'admin-1');
      expect(result).toEqual(before);
      expect(access.assertTeamAdmin).toHaveBeenCalledOnce();
      expect(tx.update).not.toHaveBeenCalled();
      expect(tx.insert).not.toHaveBeenCalled();
    },
  );

  it('does not remove the only effective Team Admin', async () => {
    const admin = membership({ role: 'team_admin', student_experience: null });
    const { tx, insertValues } = setupMutationTransaction(
      [[{ id: currentSeason.id }], [admin]],
      membership({ role: 'team_admin', student_experience: null, state: 'removed' }),
    );
    access.assertEffectiveAdminRemains.mockRejectedValueOnce(new ConflictException());
    await expect(
      makeService().removeCurrentMember(15, 'admin-1', undefined, new Date('2027-10-01T12:00:00Z')),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.update).toHaveBeenCalledOnce();
    expect(insertValues).not.toHaveBeenCalled();
  });

  it.each([
    ['denied', ForbiddenException],
    ['unavailable', ServiceUnavailableException],
  ] as const)('does not enroll when Discord admission is %s', async (result, exception) => {
    admission.verifyLinked.mockResolvedValue(result);
    const { tx } = setupTransaction([[], [{ discordId }]]);
    await expect(makeService().ensureCurrentMembership(userId, new Date())).rejects.toBeInstanceOf(
      exception,
    );
    expect(tx.insert).not.toHaveBeenCalled();
  });
});
