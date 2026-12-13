import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { expect, it, vi } from 'vitest';
import { TimeZoneController } from './time-zone.controller.js';

const session = { session: {}, user: { id: 'admin' } } as UserSession;

it.each(['Mars/Olympus', '+04:00', '', null])('rejects invalid team zone %s', async (timeZone) => {
  const controller = new TimeZoneController({} as never, {} as never);
  await expect(controller.save(session, { timeZone })).rejects.toThrow(BadRequestException);
});

it('blocks writes during impersonation', async () => {
  const controller = new TimeZoneController({} as never, {} as never);
  await expect(
    controller.save({ session: { impersonatedBy: 'admin' } } as unknown as UserSession, {
      timeZone: 'UTC',
    }),
  ).rejects.toThrow(ForbiddenException);
});

it('reads the latest saved zone and defaults to New York only before the first write', async () => {
  const limit = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ timeZone: 'UTC' }])
    .mockRejectedValueOnce(new Error('offline'));
  const controller = new TimeZoneController(
    {
      db: { select: () => ({ from: () => ({ limit }) }) },
    } as never,
    {} as never,
  );
  await expect(controller.read()).resolves.toEqual({ timeZone: 'America/New_York' });
  await expect(controller.read()).resolves.toEqual({ timeZone: 'UTC' });
  await expect(controller.read()).rejects.toThrow('offline');
});

function setupChange() {
  const access = { assertTeamAdmin: vi.fn(), assertEffectiveAdminRemains: vi.fn() };
  const write = vi.fn();
  const set = vi.fn(() => ({ where: vi.fn() }));
  const tx = {
    execute: vi.fn(),
    insert: () => ({ values: () => ({ onConflictDoUpdate: write }) }),
    select: () => ({
      from: async () => [
        { id: 1, startsOn: '2026-03-08', endsOn: '2026-03-08' },
        { id: 2, startsOn: '2026-11-01', endsOn: '2026-11-01' },
      ],
    }),
    update: () => ({ set }),
  };
  const db = { transaction: (run: (transaction: typeof tx) => unknown) => run(tx) };
  return {
    controller: new TimeZoneController({ db } as never, access as never),
    tx,
    access,
    write,
    set,
  };
}

it('rebuilds all season bounds in the new zone across both clock changes', async () => {
  const { controller, set } = setupChange();
  await controller.save(session, { timeZone: 'America/Los_Angeles' });
  expect(set).toHaveBeenCalledTimes(2);
  expect(set).toHaveBeenCalledWith({
    started_at: new Date('2026-03-08T08:00Z'),
    ended_at: new Date('2026-03-09T07:00Z'),
  });
  expect(set).toHaveBeenCalledWith({
    started_at: new Date('2026-11-01T07:00Z'),
    ended_at: new Date('2026-11-02T08:00Z'),
  });
});

it('rejects the transaction if the new authorization season has no active admin', async () => {
  const { controller, tx, access, write, set } = setupChange();
  access.assertEffectiveAdminRemains.mockRejectedValue(new Error('No admin'));
  await expect(controller.save(session, { timeZone: 'America/Chicago' })).rejects.toThrow(
    'No admin',
  );
  expect(tx.execute).toHaveBeenCalledTimes(2);
  expect(tx.execute).toHaveBeenCalledBefore(access.assertTeamAdmin);
  expect(access.assertTeamAdmin).toHaveBeenCalledWith(tx, 'admin', expect.any(Date));
  expect(access.assertTeamAdmin).toHaveBeenCalledBefore(write);
  expect(write).toHaveBeenCalledBefore(access.assertEffectiveAdminRemains);
  expect(access.assertEffectiveAdminRemains).toHaveBeenCalledWith(
    tx,
    access.assertTeamAdmin.mock.calls[0][2],
  );
  expect(set).not.toHaveBeenCalled();
});
