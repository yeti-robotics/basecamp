import { ConflictException, ForbiddenException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessService } from '../access/access.service.js';
import { SeasonAuthorizationService } from './season-authorization.service.js';
import { SeasonsService } from './seasons.service.js';

function query(rows: unknown[]) {
  const builder = {
    from: vi.fn(() => builder),
    where: vi.fn(() => builder),
    orderBy: vi.fn(() => builder),
    limit: vi.fn().mockResolvedValue(rows),
    innerJoin: vi.fn(() => builder),
    // biome-ignore lint/suspicious/noThenProperty: Drizzle queries are awaitable thenables.
    then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
  };
  return builder;
}

const database = { transaction: vi.fn(), select: vi.fn() };
const authorization = { accessFor: vi.fn(), resolveAccess: vi.fn() };
const bootstrap = { bootstrapDiscordIdForUser: vi.fn(), completeFirstSeasonInTransaction: vi.fn() };
const season = {
  id: 4,
  name: '2027–28',
  startsOn: '2027-05-15',
  endsOn: '2028-05-14',
};

const access = { assertTeamAdmin: vi.fn(), assertEffectiveAdminRemains: vi.fn() };

function makeService(adminAccess = access as unknown as AccessService) {
  return new SeasonsService(
    { db: database } as never,
    { get: async () => 'America/New_York' },
    authorization as never,
    bootstrap as never,
    adminAccess,
  );
}

function transaction(overlapping: unknown[] = [], result = season) {
  const returning = vi.fn().mockResolvedValue([result]);
  const insertValues = vi
    .fn()
    .mockReturnValue({ returning, onConflictDoNothing: () => ({ returning }) });
  const tx = {
    execute: vi.fn().mockResolvedValue(undefined),
    select: vi.fn().mockReturnValue(query(overlapping)),
    insert: vi.fn(() => ({ values: insertValues, returning })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => ({ returning })) })),
    })),
  };
  database.transaction.mockImplementation(async (callback: (transaction: typeof tx) => unknown) =>
    callback(tx),
  );
  return { tx, returning, insertValues };
}

describe('SeasonsService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-05-16T12:00:00Z'));
    authorization.accessFor.mockResolvedValue(
      new Set(['roster.view', 'season.view', 'team.manage']),
    );
    authorization.resolveAccess.mockImplementation(async () => ({
      permissions: await authorization.accessFor(),
      bootstrapDiscordId: null,
    }));
  });

  afterEach(() => vi.useRealTimers());

  it('derives the period, selection and suggested dates from the authorized season list', async () => {
    database.select.mockReturnValue(query([season]));
    expect(await makeService().viewFor('admin')).toMatchObject({
      seasons: [{ ...season, period: 'current' }],
      currentSeasonId: season.id,
      suggestedDates: { startsOn: '2028-05-15', endsOn: '2029-05-14' },
    });
    expect(database.select).toHaveBeenCalledOnce();
  });

  it('rejects invalid date ranges before opening a transaction', async () => {
    const service = makeService();
    await expect(
      service.create({ startsOn: '2027-05-16', endsOn: '2027-05-15' }, 'admin'),
    ).rejects.toThrow('End date must be on or after start date');
    expect(database.transaction).not.toHaveBeenCalled();
  });

  it('rejects overlapping date ranges inside a serialized transaction', async () => {
    const { tx } = transaction([{ id: 3 }]);
    await expect(
      makeService().create({ startsOn: season.startsOn, endsOn: season.endsOn }, 'admin'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.execute).toHaveBeenCalledTimes(2);
  });

  it('creates an adjacent season and keeps local midnight bounds in the legacy timestamps', async () => {
    const { insertValues } = transaction([]);
    await expect(
      makeService().create({ startsOn: season.startsOn, endsOn: season.endsOn }, 'admin'),
    ).resolves.toEqual(season);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        started_at: new Date('2027-05-15T04:00:00Z'),
        ended_at: new Date('2028-05-15T04:00:00Z'),
      }),
    );
    expect(insertValues).toHaveBeenCalledWith([
      expect.objectContaining({ audience: 'rookie', threshold: 50 }),
      expect.objectContaining({ audience: 'veteran', threshold: 100 }),
      expect.objectContaining({ audience: 'member', threshold: 75 }),
      expect.objectContaining({ audience: 'leadership', threshold: 85 }),
    ]);
  });

  it('copies the preceding season’s adjusted and disabled rules to an independent set', async () => {
    const { tx, insertValues, returning } = transaction();
    const rules = [
      { metric: 'outreach', audience: 'rookie', operator: 'gte', threshold: 56, enabled: true },
      { metric: 'outreach', audience: 'veteran', operator: 'gte', threshold: 105, enabled: false },
      { metric: 'attendance', audience: 'member', operator: 'gte', threshold: 70, enabled: true },
      {
        metric: 'attendance',
        audience: 'leadership',
        operator: 'gte',
        threshold: 90,
        enabled: true,
      },
    ];
    tx.select
      .mockReturnValueOnce(query([]))
      .mockReturnValueOnce(query([{ id: 3 }]))
      .mockReturnValueOnce(query(rules));
    returning.mockResolvedValueOnce([season]).mockResolvedValueOnce([{ id: 12 }]);
    await makeService().create(season, 'admin');
    expect(insertValues).toHaveBeenCalledWith(rules.map((rule) => ({ ...rule, set_id: 12 })));
  });

  it('allows an authorized first-admin bootstrap to create the season in the same transaction', async () => {
    const { tx } = transaction([]);
    database.select.mockReturnValueOnce(query([]));
    bootstrap.bootstrapDiscordIdForUser
      .mockResolvedValueOnce('123456789012345678')
      .mockResolvedValue(null);
    const realAuthorization = new SeasonAuthorizationService(
      { db: database } as never,
      bootstrap as never,
      { get: async () => 'UTC' },
    );
    authorization.resolveAccess.mockImplementation(
      realAuthorization.resolveAccess.bind(realAuthorization),
    );
    await makeService().create(
      { startsOn: season.startsOn, endsOn: season.endsOn },
      'bootstrap-user',
    );
    expect(bootstrap.bootstrapDiscordIdForUser).toHaveBeenCalledExactlyOnceWith(
      'bootstrap-user',
      'seasons',
    );
    expect(bootstrap.completeFirstSeasonInTransaction).toHaveBeenCalledWith(
      tx,
      'bootstrap-user',
      season.id,
      '123456789012345678',
    );
  });

  it('keeps prior admin access when an adjacent season becomes current before anyone joins', async () => {
    const previous = { ...season, id: 3, startsOn: '2026-05-15', endsOn: '2027-05-14' };
    const admin = {
      userId: 'admin',
      role: 'team_admin',
      state: 'active',
      banned: false,
      admitted: true,
    };
    const { tx } = transaction();
    const adminAccess = new AccessService({ db: database } as never, { get: async () => 'UTC' });
    tx.select
      .mockReturnValueOnce(query([{ banned: false }]))
      .mockReturnValueOnce(query([previous]))
      .mockReturnValueOnce(query([admin]))
      .mockReturnValueOnce(query([]))
      .mockReturnValueOnce(query([season, previous]))
      .mockReturnValueOnce(query([]))
      .mockReturnValueOnce(query([admin]));

    await expect(makeService(adminAccess).create(season, 'admin')).resolves.toEqual(season);
  });

  it.each(['create', 'update'] as const)(
    'rejects a season %s that makes an empty season the effective source of admin access',
    async (action) => {
      const previous = { ...season, id: 3, startsOn: '2026-05-15', endsOn: '2027-05-13' };
      const emptySeason = { ...season, startsOn: '2027-05-14', endsOn: '2027-05-14' };
      const admin = {
        userId: 'admin',
        role: 'team_admin',
        state: 'active',
        banned: false,
        admitted: true,
      };
      const { tx, returning } = transaction([], emptySeason);
      const adminAccess = new AccessService({ db: database } as never, { get: async () => 'UTC' });
      tx.select
        .mockReturnValueOnce(query([{ banned: false }]))
        .mockReturnValueOnce(query([previous]))
        .mockReturnValueOnce(query([admin]));
      if (action === 'update') tx.select.mockReturnValueOnce(query([season]));
      tx.select
        .mockReturnValueOnce(query([]))
        .mockReturnValueOnce(query([emptySeason, previous]))
        .mockReturnValueOnce(query([]));

      const service = makeService(adminAccess);
      const mutation =
        action === 'create'
          ? service.create(emptySeason, 'admin')
          : service.update(season.id, emptySeason, 'admin');
      await expect(mutation).rejects.toThrow('without an active Team Admin');
      expect(returning).toHaveBeenCalledOnce();
      expect(tx.insert).toHaveBeenCalledTimes(action === 'create' ? 1 : 0);
    },
  );

  it('rejects season creation without Team Admin or bootstrap authority', async () => {
    authorization.accessFor.mockResolvedValue(new Set(['roster.view', 'season.view']));
    await expect(
      makeService().create({ startsOn: season.startsOn, endsOn: season.endsOn }, 'mentor'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(database.transaction).not.toHaveBeenCalled();
  });
});
