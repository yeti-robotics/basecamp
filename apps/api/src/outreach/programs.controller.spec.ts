import type { UserSession } from '@thallesp/nestjs-better-auth';
import { expect, it, vi } from 'vitest';
import { ProgramsController } from './programs.controller.js';
import type { ProgramsService } from './programs.service.js';
import { RollController } from './roll.controller.js';
import type { RollService } from './roll.service.js';

const session = { user: { id: 'mentor' }, session: {} } as UserSession;

it('uses the signed-in actor and route IDs for program, roster and session changes', () => {
  const service = { list: vi.fn(), save: vi.fn(), add: vi.fn(), end: vi.fn(), change: vi.fn() };
  const controller = new ProgramsController(service as unknown as ProgramsService);
  const program = { name: 'FLL', peopleReached: 12 };
  const member = { userId: 'volunteer', role: 'regular' };
  const change = { action: 'cancel' };

  controller.list(session);
  controller.create(session, program);
  controller.edit(session, 5, program);
  controller.add(session, 5, member);
  controller.end(session, 5, 17);
  controller.change(session, 5, 23, change);

  expect(service.list).toHaveBeenCalledWith('mentor');
  expect(service.save.mock.calls).toEqual([
    ['mentor', program],
    ['mentor', program, 5],
  ]);
  expect(service.add).toHaveBeenCalledWith('mentor', 5, member);
  expect(service.end).toHaveBeenCalledWith('mentor', 5, 17);
  expect(service.change).toHaveBeenCalledWith('mentor', 5, 23, change);
});

it('only publishes dates through the publish endpoint', () => {
  const schedule = vi.fn();
  const controller = new ProgramsController({ schedule } as unknown as ProgramsService);
  const dates = { days: [3], intervalWeeks: 1 };
  controller.preview(session, 5, dates);
  controller.publish(session, 5, dates);
  expect(schedule.mock.calls).toEqual([
    ['mentor', 5, dates, true],
    ['mentor', 5, dates, false],
  ]);
});

it('reads and saves the roll for the requested session under the authenticated mentor', () => {
  const service = { sheet: vi.fn(), save: vi.fn() };
  const controller = new RollController(service as unknown as RollService);
  const roll = { marks: [{ userId: 'volunteer', outcome: 'absent' }] };
  controller.sheet(session, 23);
  controller.save(session, 23, roll);
  expect(service.sheet).toHaveBeenCalledWith('mentor', 23);
  expect(service.save).toHaveBeenCalledWith('mentor', 23, roll);
});
