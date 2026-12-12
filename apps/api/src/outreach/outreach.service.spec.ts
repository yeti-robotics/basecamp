import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { EventsService } from '../events/events.service.js';
import { OutreachService } from './outreach.service.js';

const season = { id: 1, starts_on: '2026-01-01', ends_on: '2026-12-31' };
const staff = { role: 'mentor' };
const student = { role: 'student' };
const future = new Date('2026-11-02T12:00:00Z');
const event = {
  season_id: 1,
  id: 4,
  status: 'scheduled',
  starts_at: future,
  registration_closes_at: future,
  outreach_capacity: 3,
};
const unassignedInput = {
  name: 'Robot demo',
  location: 'Library',
  startsAt: future.toISOString(),
  endsAt: '2026-11-02T14:00:00Z',
  registrationClosesAt: future.toISOString(),
  capacity: 3,
};
const input = { ...unassignedInput, supervisorUserId: 'mentor' };

function setup(...results: object[][]) {
  const rows = [...results];
  const chain = () => {
    const query = Object.assign(Promise.resolve(rows.shift() ?? []), {
      from: vi.fn().mockReturnThis(),
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
    });
    return query;
  };
  const tx = {
    select: vi.fn(chain),
    execute: vi.fn(),
    insert: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    returning: vi.fn(async () => [{ id: 4 }]),
    onConflictDoUpdate: vi.fn(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    where: vi.fn(),
  };
  const db = {
    ...tx,
    transaction: vi.fn(async (action: (trx: typeof tx) => Promise<unknown>) => action(tx)),
  };
  const database = { db } as unknown as DatabaseService;
  const config = { get: () => 'UTC' } as unknown as ConfigService;
  const eventService = new EventsService(
    database,
    {} as ConstructorParameters<typeof EventsService>[1],
  );
  return { service: new OutreachService(database, config, eventService), tx };
}

describe('OutreachService', () => {
  beforeEach(() => vi.useFakeTimers().setSystemTime(new Date('2026-11-01T12:00:00Z')));
  afterEach(() => vi.useRealTimers());

  it('lists opportunities and eligible supervisors for staff', async () => {
    const { service } = setup([season], [staff], [event], [{ id: 'mentor' }]);
    await expect(service.list('mentor')).resolves.toMatchObject({
      canManage: true,
      canRegister: false,
      opportunities: [event],
      supervisors: [{ id: 'mentor' }],
    });
  });

  it('lists student opportunities and personal history', async () => {
    const { service } = setup([season], [student], [event]);
    await expect(service.list('student')).resolves.toMatchObject({
      canManage: false,
      canRegister: true,
      opportunities: [event],
    });
  });

  it('creates a calendar event and assigns the supervisor', async () => {
    const { service, tx } = setup([season], [staff], [staff]);
    await expect(service.save('mentor', input)).resolves.toEqual({ id: 4 });
    expect(tx.values).toHaveBeenCalledWith(
      expect.objectContaining({
        event_type: 'outreach',
        hour_category: 'outreach',
        supervisor_user_id: 'mentor',
      }),
    );
  });

  it('creates an unassigned opportunity when the supervisor is omitted', async () => {
    const { service, tx } = setup([season], [staff]);
    await expect(service.save('mentor', unassignedInput)).resolves.toEqual({ id: 4 });
    expect(tx.values).toHaveBeenCalledWith(expect.objectContaining({ supervisor_user_id: null }));
  });

  it('assigns or clears an upcoming opportunity’s supervisor', async () => {
    const unassigned = { ...event, supervisor_user_id: null };
    const assigned = { ...event, supervisor_user_id: 'mentor' };
    const assignment = setup([season], [staff], [staff], [unassigned], [{ count: 1 }]);
    await expect(assignment.service.save('mentor', input, 4)).resolves.toEqual({ id: 4 });
    expect(assignment.tx.set).toHaveBeenCalledWith(
      expect.objectContaining({ supervisor_user_id: 'mentor' }),
    );

    const clearing = setup([season], [staff], [assigned], [{ count: 1 }]);
    await expect(
      clearing.service.save('mentor', { ...input, supervisorUserId: null }, 4),
    ).resolves.toEqual({ id: 4 });
    expect(clearing.tx.set).toHaveBeenCalledWith(
      expect.objectContaining({ supervisor_user_id: null }),
    );
  });

  it('rejects a supervisor who is not active staff', async () => {
    const { service, tx } = setup([season], [staff], [student]);
    await expect(service.save('mentor', { ...input, supervisorUserId: 'student' })).rejects.toThrow(
      'Select an active mentor or Team Admin as supervisor',
    );
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('rejects ineligible managers and permits eligible capacity changes', async () => {
    await expect(setup([season], [student]).service.save('student', input)).rejects.toThrow(
      'Only active',
    );
    const { service, tx } = setup([season], [staff], [staff], [event], [{ count: 1 }]);
    await expect(service.save('mentor', input, 4)).resolves.toEqual({ id: 4 });
    expect(tx.set).toHaveBeenCalledWith(expect.objectContaining({ outreach_capacity: 3 }));
    await expect(
      setup([season], [staff], [staff], [event], [{ count: 5 }]).service.save('mentor', input, 4),
    ).rejects.toThrow('Capacity cannot');
  });

  it('registers once, honors capacity and rejects closed registration', async () => {
    const { service, tx } = setup([season], [event], [student], [], [student], [{ count: 2 }]);
    await expect(service.register('student', 4)).resolves.toEqual({ registered: true });
    expect(tx.onConflictDoUpdate).toHaveBeenCalledOnce();
    await expect(
      setup([season], [event], [student], [{ withdrawn_at: null }]).service.register('student', 4),
    ).resolves.toEqual({ registered: true });
    await expect(
      setup([season], [event], [student], [], [student], [{ count: 3 }]).service.register(
        'student',
        4,
      ),
    ).rejects.toThrow('full');
    await expect(
      setup(
        [season],
        [{ ...event, registration_closes_at: new Date(0) }],
        [student],
        [],
      ).service.register('student', 4),
    ).rejects.toThrow('closed');
  });

  it('allows withdrawal and staff participant removal, and keeps cancelled opportunities', async () => {
    await expect(
      setup([season], [event], [student]).service.withdraw('student', 4),
    ).resolves.toEqual({ registered: false });
    await expect(
      setup([season], [staff], [event]).service.manageParticipant('mentor', 4, 'student', false),
    ).resolves.toEqual({ registered: false });
    await expect(
      setup([season], [staff], [event], [{ userId: 'student' }]).service.participants('mentor', 4),
    ).resolves.toEqual([{ userId: 'student' }]);
    await expect(setup([season], [staff], [event]).service.cancel('mentor', 4)).resolves.toEqual({
      id: 4,
    });
  });
});
