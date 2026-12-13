import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { expect, it, vi } from 'vitest';
import { TimeZoneController } from './time-zone.controller.js';

const session = { session: {} } as UserSession;

it.each(['Mars/Olympus', '+04:00', '', null])('rejects invalid team zone %s', async (timeZone) => {
  const controller = new TimeZoneController({} as never);
  await expect(controller.save(session, { timeZone })).rejects.toThrow(BadRequestException);
});

it('blocks writes during impersonation', async () => {
  const controller = new TimeZoneController({} as never);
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
  const controller = new TimeZoneController({
    db: { select: () => ({ from: () => ({ limit }) }) },
  } as never);
  await expect(controller.read()).resolves.toEqual({ timeZone: 'America/New_York' });
  await expect(controller.read()).resolves.toEqual({ timeZone: 'UTC' });
  await expect(controller.read()).rejects.toThrow('offline');
});
