import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessService } from '../access/access.service.js';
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
const authorization = { accessFor: vi.fn() };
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
    new ConfigService({ BASECAMP_TIME_ZONE: 'America/New_York' }),
    authorization as never,
    bootstrap as never,
    adminAccess,
  );
}

function transaction(overlapping: unknown[] = [], result = season) {
  const returning = vi.fn().mockResolvedValue([result]);
  const insertValues = vi.fn().mockReturnValue({ returning });
  const tx = {
    execute: vi.fn().mockResolvedValue(undefined),
    select: vi.fn().mockReturnValue(query(overlapping)),
    insert: vi.fn(() => ({ values: insertValues, returning })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => ({ returning })) })),
    })),
  };
  database.transaction.mockImplementation(async (callback: (tx: typeof tx) => unknown) =>
    callback(tx),
  );
  return { tx, returning, insertValues };
}

describe('SeasonsService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-05-16T12:00:00Z'));
    authorization.accessFor.mockResolvedValue({
      canManage: true,
      canView: true,
      canBootstrap: false,
    });
    bootstrap.bootstrapDiscordIdForUser.mockResolvedValue(null);
  });

  afterEach(() => vi.useRealTimers());

  it('rejects invalid date ranges before opening a transaction', async () => {
    const service = makeService();
    await expect(
      service.create(
        { name: 'Broken season', startsOn: '2027-05-16', endsOn: '2027-05-15' },
        'admin',
      ),
    ).rejects.toThrow('End date must be on or after start date');
    expect(database.transaction).not.toHaveBeenCalled();
  });

  it('rejects overlapping date ranges inside a serialized transaction', async () => {
    const { tx } = transaction([{ id: 3 }]);
    await expect(
      makeService().create(
        { name: season.name, startsOn: season.startsOn, endsOn: season.endsOn },
        'admin',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.execute).toHaveBeenCalledTimes(2);
  });

  it('creates an adjacent season and keeps local midnight bounds in the legacy timestamps', async () => {
    const { tx, returning } = transaction([]);
    await expect(
      makeService().create(
        { name: season.name, startsOn: season.startsOn, endsOn: season.endsOn },
        'admin',
      ),
    ).resolves.toEqual(season);
    expect(returning).toHaveBeenCalledOnce();
    expect(tx.insert).toHaveBeenCalledTimes(2);
  });

  it('allows an authorized first-admin bootstrap to create the season in the same transaction', async () => {
    const { tx } = transaction([]);
    authorization.accessFor.mockResolvedValue({
      canManage: false,
      canView: false,
      canBootstrap: true,
    });
    bootstrap.bootstrapDiscordIdForUser.mockResolvedValue('123456789012345678');
    await makeService().create(
      { name: season.name, startsOn: season.startsOn, endsOn: season.endsOn },
      'bootstrap-user',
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
    const admin = { userId: 'admin', role: 'team_admin', state: 'active', banned: false };
    const { tx } = transaction();
    const adminAccess = new AccessService({ db: database } as never, new ConfigService());
    tx.select
      .mockReturnValueOnce(query([{ banned: false }]))
      .mockReturnValueOnce(query([previous]))
      .mockReturnValueOnce(query([admin]))
      .mockReturnValueOnce(query([]))
      .mockReturnValueOnce(query([season, previous]))
      .mockReturnValueOnce(query([]))
      .mockReturnValueOnce(query([admin]));

    await expect(makeService(adminAccess).create(season, 'admin')).resolves.toEqual(season);
    expect(tx.insert).toHaveBeenCalledTimes(2);
  });

  it.each(['create', 'update'] as const)(
    'rejects a season %s that makes an empty season the effective source of admin access',
    async (action) => {
      const previous = { ...season, id: 3, startsOn: '2026-05-15', endsOn: '2027-05-13' };
      const emptySeason = { ...season, startsOn: '2027-05-14', endsOn: '2027-05-14' };
      const admin = { userId: 'admin', role: 'team_admin', state: 'active', banned: false };
      const { tx, returning } = transaction([], emptySeason);
      const adminAccess = new AccessService({ db: database } as never, new ConfigService());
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
    authorization.accessFor.mockResolvedValue({
      canManage: false,
      canView: true,
      canBootstrap: false,
    });
    await expect(
      makeService().create(
        { name: season.name, startsOn: season.startsOn, endsOn: season.endsOn },
        'mentor',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(database.transaction).not.toHaveBeenCalled();
  });
});
