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
    onConflictDoNothing: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    where: vi.fn(),
  };
  const db = {
    ...tx,
    transaction: vi.fn(async (action: (trx: typeof tx) => Promise<unknown>) => action(tx)),
  };
  const database = { db } as unknown as DatabaseService;
  const config = { get: async () => 'UTC' };
  const eventService = new EventsService(
    database,
    {} as ConstructorParameters<typeof EventsService>[1],
  );
  return { service: new OutreachService(database, config, eventService), tx };
}

describe('OutreachService', () => {
  beforeEach(() => vi.useFakeTimers().setSystemTime(new Date('2026-11-01T12:00:00Z')));
  afterEach(() => vi.useRealTimers());

  it.each([-1, 2.1, 2147483648, '5', undefined])(
    'rejects invalid reach %s',
    async (peopleReached) => {
      const { service, tx } = setup([season], [staff]);
      await expect(
        service.saveReach('mentor', 4, { previous: null, peopleReached }),
      ).rejects.toThrow('whole number');
      expect(tx.update).not.toHaveBeenCalled();
    },
  );

  it('restricts reach to staff', async () => {
    const { service, tx } = setup([season], [student]);
    await expect(
      service.saveReach('student', 4, { previous: null, peopleReached: 17 }),
    ).rejects.toThrow('Only active');
    expect(tx.update).not.toHaveBeenCalled();
  });

  it.each([0, null, 17])('writes reach independently of attendance (%s)', async (peopleReached) => {
    const { service, tx } = setup([season], [staff]);
    tx.where.mockReturnValue({ returning: async () => [{ peopleReached }] });
    await expect(service.saveReach('mentor', 4, { previous: 45, peopleReached })).resolves.toEqual({
      peopleReached,
    });
    expect(tx.set).toHaveBeenCalledWith({
      people_reached: peopleReached,
      updated_at: expect.any(Date),
    });
  });

  it('reports conflicts when the conditional reach update matches no event', async () => {
    const { service, tx } = setup([season], [staff]);
    tx.where.mockReturnValue({ returning: async () => [] });
    await expect(
      service.saveReach('mentor', 4, { previous: null, peopleReached: 1 }),
    ).rejects.toThrow('Reload');
  });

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

  it('prevents standalone edits from bypassing program scheduling rules', async () => {
    const scheduled = { ...event, outreach_program_id: 1, outreach_schedule_id: 2 };
    const { service, tx } = setup([season], [staff], [staff], [scheduled], [{ count: 1 }]);
    await expect(service.save('mentor', input, 4)).rejects.toThrow('outreach program');
    expect(tx.set).not.toHaveBeenCalled();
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

  it('records the sender’s consent with no roster change and rejects duplicate requests', async () => {
    const registered = { withdrawn_at: null, attendance_id: null };
    const membershipAndRegistration = [[event], [season], [student], [registered], [student], []];
    const first = setup(...membershipAndRegistration);
    await expect(first.service.requestSwap('sender', 4, 'replacement')).resolves.toEqual({ id: 4 });
    expect(first.tx.values).toHaveBeenCalledWith(
      expect.objectContaining({
        event_id: 4,
        outgoing_user_id: 'sender',
        incoming_user_id: 'replacement',
      }),
    );
    expect(first.tx.update).not.toHaveBeenCalled();

    const duplicate = setup(...membershipAndRegistration);
    duplicate.tx.returning.mockResolvedValueOnce([]);
    await expect(duplicate.service.requestSwap('sender', 4, 'replacement')).rejects.toThrow(
      'already have a pending swap',
    );
    expect(() => first.service.requestSwap('sender', 4, 'sender')).toThrow('different member');
  });

  it('rejects acceptance from the sender and lets the sender cancel without changing the roster', async () => {
    const pending = {
      outgoing_user_id: 'sender',
      incoming_user_id: 'replacement',
      status: 'pending',
    };
    const unauthorized = setup([pending]);
    await expect(unauthorized.service.resolveSwap('sender', 4, 1, 'accept')).rejects.toThrow(
      'Only the designated participant',
    );
    expect(unauthorized.tx.update).not.toHaveBeenCalled();
    const cancelled = setup([pending], [event], [season]);
    await expect(cancelled.service.resolveSwap('sender', 4, 1, 'cancel')).resolves.toEqual({
      status: 'cancelled',
    });
    expect(cancelled.tx.update).toHaveBeenCalledTimes(1);
    expect(cancelled.tx.insert).not.toHaveBeenCalled();
  });

  it('rejects accepting a pending offer for a program with swaps disabled', async () => {
    const { service, tx } = setup(
      [{ outgoing_user_id: 'sender', incoming_user_id: 'replacement', status: 'pending' }],
      [{ ...event, outreach_program_id: 2 }],
      [season],
      [{ allowSwaps: false }],
    );
    await expect(service.resolveSwap('replacement', 4, 1, 'accept')).rejects.toThrow(
      'Volunteer swaps are disabled for this program.',
    );
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('shows an expired request to its replacement after the opportunity starts', async () => {
    const { service } = setup(
      [season],
      [student],
      [event],
      [
        {
          id: 1,
          eventId: 4,
          outgoingId: 'sender',
          outgoingName: 'Sender Name',
          incomingName: 'Replacement Name',
          status: 'pending',
          eventStatus: 'scheduled',
          startsAt: new Date(0),
          seasonId: 1,
        },
      ],
    );
    await expect(service.list('replacement')).resolves.toMatchObject({
      swaps: [
        { id: 1, eventId: 4, direction: 'incoming', otherName: 'Sender Name', status: 'expired' },
      ],
    });
  });

  it('allows the named replacement to accept and take the spot after registration closes', async () => {
    const pending = {
      outgoing_user_id: 'sender',
      incoming_user_id: 'replacement',
      status: 'pending',
    };
    const { service, tx } = setup(
      [pending],
      [{ ...event, registration_closes_at: new Date(0) }],
      [season],
      [student],
      [{ withdrawn_at: null, attendance_id: null }],
      [student],
      [],
    );
    await expect(service.resolveSwap('replacement', 4, 1, 'accept')).resolves.toEqual({
      status: 'accepted',
    });
    expect(tx.values).toHaveBeenCalledWith(
      expect.objectContaining({ event_id: 4, user_id: 'replacement' }),
    );
  });

  it('blocks acceptance after the opportunity starts or the replacement loses eligibility', async () => {
    const request = {
      outgoing_user_id: 'sender',
      incoming_user_id: 'replacement',
      status: 'pending',
    };
    const started = setup([request], [{ ...event, starts_at: new Date(0) }], [season]);
    await expect(started.service.resolveSwap('replacement', 4, 1, 'accept')).rejects.toThrow(
      'until an opportunity starts',
    );
    expect(started.tx.update).not.toHaveBeenCalled();

    const ineligible = setup(
      [request],
      [event],
      [season],
      [student],
      [{ withdrawn_at: null, attendance_id: null }],
      [],
    );
    await expect(ineligible.service.resolveSwap('replacement', 4, 1, 'accept')).rejects.toThrow(
      'replacement must have an active student membership',
    );
    expect(ineligible.tx.update).not.toHaveBeenCalled();
    expect(ineligible.tx.insert).not.toHaveBeenCalled();
  });

  it('rejects unilateral withdrawal and staff removal while allowing event cancellation', async () => {
    await expect(
      setup([season], [event], [student]).service.withdraw('student', 4),
    ).rejects.toThrow('through an accepted swap');
    await expect(
      setup([season], [staff], [event]).service.manageParticipant('mentor', 4, 'student', false),
    ).rejects.toThrow('through an accepted swap');
    await expect(
      setup([season], [staff], [event], [{ userId: 'student' }]).service.participants('mentor', 4),
    ).resolves.toEqual([{ userId: 'student' }]);
    await expect(setup([season], [staff], [event]).service.cancel('mentor', 4)).resolves.toEqual({
      id: 4,
    });
  });
});
