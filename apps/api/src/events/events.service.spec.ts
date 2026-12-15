import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventsService } from './events.service.js';

function selectQuery(rows: unknown[]) {
  const builder = {
    from: vi.fn(() => builder),
    innerJoin: vi.fn(() => builder),
    where: vi.fn(() => builder),
    orderBy: vi.fn().mockResolvedValue(rows),
    limit: vi.fn().mockResolvedValue(rows),
  };
  return builder;
}

function insertQuery(rows: unknown[]) {
  const builder = {
    values: vi.fn(() => builder),
    returning: vi.fn().mockResolvedValue(rows),
  };
  return builder;
}

function updateQuery(rows: unknown[] = []) {
  const builder = {
    set: vi.fn(() => builder),
    where: vi.fn(() => builder),
    returning: vi.fn().mockResolvedValue(rows),
  };
  return builder;
}

const database = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  transaction: vi.fn(),
  execute: vi.fn(),
};
const authorization = { timeZone: () => 'America/New_York', allows: vi.fn() };

const input = {
  seasonId: 4,
  name: '  Weekly build meeting ',
  description: '  Drivetrain assembly ',
  location: ' Robotics lab ',
  startsAt: '2026-11-10T21:30:00.000Z',
  endsAt: '2026-11-11T00:00:00.000Z',
  eventType: 'meeting' as const,
  hourCategory: 'meeting' as const,
};

const event = {
  id: 7,
  seasonId: 4,
  seasonName: '2026–27',
  name: 'Weekly build meeting',
  description: 'Drivetrain assembly',
  location: 'Robotics lab',
  startsAt: new Date(input.startsAt),
  endsAt: new Date(input.endsAt),
  eventType: 'meeting',
  hourCategory: 'meeting',
  status: 'scheduled',
};

const storedEvent = {
  id: 7,
  season_id: 4,
  name: 'Weekly build meeting',
  description: null,
  location: 'Robotics lab',
  starts_at: new Date(input.startsAt),
  ends_at: new Date(input.endsAt),
  event_type: 'meeting',
  hour_category: 'meeting',
  status: 'scheduled',
};

function makeService() {
  return new EventsService({ db: database } as never, authorization as never);
}

describe('EventsService', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    authorization.allows.mockResolvedValue(true);
  });

  it('lists events with their season names in start order', async () => {
    const query = selectQuery([event]);
    database.select.mockReturnValueOnce(query);

    await expect(makeService().list()).resolves.toEqual([event]);
    expect(query.innerJoin).toHaveBeenCalledOnce();
    expect(query.orderBy).toHaveBeenCalledOnce();
  });

  describe('meeting removal', () => {
    it('requires Team Admin access before touching the meeting', async () => {
      authorization.allows.mockResolvedValue(false);
      await expect(makeService().removeMeeting(7, 'member')).rejects.toThrow(ForbiddenException);
      expect(database.delete).not.toHaveBeenCalled();
    });

    it('distinguishes missing meetings from protected events', async () => {
      database.delete.mockReturnValue(updateQuery());
      database.select
        .mockReturnValueOnce(selectQuery([]))
        .mockReturnValueOnce(selectQuery([{ ...storedEvent, status: 'cancelled' }]));
      await expect(makeService().removeMeeting(7, 'admin')).rejects.toThrow(NotFoundException);
      await expect(makeService().removeMeeting(7, 'admin')).rejects.toThrow(
        'Only scheduled meetings',
      );
    });

    it('explains foreign key conflicts without masking unrelated failures', async () => {
      const query = updateQuery();
      database.delete.mockReturnValue(query);
      query.returning
        .mockRejectedValueOnce(new Error('query', { cause: { code: '23503' } }))
        .mockRejectedValueOnce(new Error('offline'));
      await expect(makeService().removeMeeting(7, 'admin')).rejects.toThrow('linked records');
      await expect(makeService().removeMeeting(7, 'admin')).rejects.toThrow('offline');
    });
  });

  describe('recurring meetings', () => {
    const season = { startsOn: '2027-01-01', endsOn: '2027-05-31' };
    const schedule = {
      seasonId: 4,
      name: '  Build meeting ',
      location: ' Workshop ',
      periods: [
        {
          startsOn: '2027-01-05',
          endsOn: '2027-01-12',
          times: [{ days: [2], startsAt: '18:00', endsAt: '21:00' }],
        },
      ],
      breaks: [],
    };
    const first = {
      startsAt: new Date('2027-01-05T23:00:00Z'),
      endsAt: new Date('2027-01-06T02:00:00Z'),
    };

    function returnMeetings(existing: unknown[]) {
      const matchingMeetings = selectQuery([]);
      matchingMeetings.where.mockReturnValueOnce(Promise.resolve(existing) as never);
      database.select
        .mockReturnValueOnce(selectQuery([season]))
        .mockReturnValueOnce(matchingMeetings);
    }

    it('shows which dates are already scheduled without inserting events', async () => {
      returnMeetings([first]);
      await expect(makeService().previewRecurring(schedule, 'admin')).resolves.toMatchObject({
        name: 'Build meeting',
        location: 'Workshop',
        meetings: [
          { ...first, alreadyScheduled: true },
          { date: '2027-01-12', alreadyScheduled: false },
        ],
      });
      expect(database.transaction).not.toHaveBeenCalled();
      expect(database.insert).not.toHaveBeenCalled();
    });

    it('publishes only missing meetings under the creating admin', async () => {
      returnMeetings([first]);
      database.transaction.mockImplementationOnce((work) => work(database));
      const values = vi.fn().mockResolvedValue(undefined);
      database.insert.mockReturnValueOnce({ values });
      await expect(makeService().publishRecurring(schedule, 'admin')).resolves.toEqual({
        published: 1,
        alreadyScheduled: 1,
      });
      expect(values).toHaveBeenCalledWith([
        {
          season_id: 4,
          name: 'Build meeting',
          location: 'Workshop',
          starts_at: new Date('2027-01-12T23:00:00Z'),
          ends_at: new Date('2027-01-13T02:00:00Z'),
          event_type: 'meeting',
          hour_category: 'meeting',
          created_by: 'admin',
        },
      ]);
    });

    it.each([
      [
        'all matching dates fall during breaks',
        [2],
        'All meeting dates in schedule period 2 fall during breaks. Adjust the break or schedule period.',
      ],
      [
        'the selected days never occur',
        [5],
        'None of the selected days occur in schedule period 2. Change the period dates or choose different days.',
      ],
    ])('rejects preview and publish when %s in a later period', async (_case, days, message) => {
      const scheduleWithEmptyPeriod = {
        ...schedule,
        periods: [
          ...schedule.periods,
          {
            startsOn: '2027-01-18',
            endsOn: '2027-01-20',
            times: [{ days, startsAt: '18:00', endsAt: '21:00' }],
          },
        ],
        breaks: [{ name: 'Winter break', startsOn: '2027-01-19', endsOn: '2027-01-19' }],
      };
      database.select.mockReturnValue(selectQuery([season]));
      database.transaction.mockImplementationOnce((work) => work(database));

      const service = makeService();
      await expect(service.previewRecurring(scheduleWithEmptyPeriod, 'admin')).rejects.toThrow(
        message,
      );
      await expect(service.publishRecurring(scheduleWithEmptyPeriod, 'admin')).rejects.toThrow(
        message,
      );
      expect(database.insert).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('rejects members without Team Admin access before touching the database', async () => {
      authorization.allows.mockResolvedValue(false);

      await expect(makeService().create(input, 'member')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(authorization.allows).toHaveBeenCalledWith('member', 'team.manage');
      expect(database.select).not.toHaveBeenCalled();
      expect(database.insert).not.toHaveBeenCalled();
    });

    it.each([
      ['missing details', null, 'Event details are required'],
      ['an invalid season', { ...input, seasonId: 0 }, 'Choose a valid season'],
      ['an out-of-range season', { ...input, seasonId: 2_147_483_648 }, 'Choose a valid season'],
      ['a blank name', { ...input, name: '   ' }, 'Name is required'],
      ['a blank location', { ...input, location: '' }, 'Location is required'],
      ['a non-text description', { ...input, description: 5 }, 'Description must be text'],
      ['a missing start time', { ...input, startsAt: undefined }, 'Start time is required'],
      [
        'an invalid end time',
        { ...input, endsAt: 'not a date' },
        'End time must be a valid timestamp',
      ],
      [
        'an end before the start',
        { ...input, endsAt: input.startsAt },
        'End time must be after start time',
      ],
      ['an unknown event type', { ...input, eventType: 'party' }, 'Choose a valid event type'],
      [
        'an unknown hour category',
        { ...input, hourCategory: 'bonus' },
        'Choose a valid hour contribution',
      ],
    ])('rejects %s', async (_case, body, message) => {
      const result = makeService().create(body as never, 'admin');

      await expect(result).rejects.toBeInstanceOf(BadRequestException);
      await expect(result).rejects.toThrow(message);
      expect(database.insert).not.toHaveBeenCalled();
    });

    it('rejects a season that does not exist', async () => {
      database.select.mockReturnValueOnce(selectQuery([]));

      await expect(makeService().create(input, 'admin')).rejects.toThrow('Season not found');
      expect(database.insert).not.toHaveBeenCalled();
    });

    it('stores trimmed details with the creating admin and returns the saved event', async () => {
      const insert = insertQuery([{ id: 7 }]);
      database.select
        .mockReturnValueOnce(selectQuery([{ id: 4 }]))
        .mockReturnValueOnce(selectQuery([event]));
      database.insert.mockReturnValueOnce(insert);

      await expect(makeService().create(input, 'admin')).resolves.toEqual(event);
      expect(insert.values).toHaveBeenCalledWith({
        season_id: 4,
        name: 'Weekly build meeting',
        description: 'Drivetrain assembly',
        location: 'Robotics lab',
        time_zone: null,
        starts_at: new Date(input.startsAt),
        ends_at: new Date(input.endsAt),
        event_type: 'meeting',
        hour_category: 'meeting',
        created_by: 'admin',
      });
    });

    it('stores a blank description as null', async () => {
      const insert = insertQuery([{ id: 7 }]);
      database.select
        .mockReturnValueOnce(selectQuery([{ id: 4 }]))
        .mockReturnValueOnce(selectQuery([event]));
      database.insert.mockReturnValueOnce(insert);

      await makeService().create({ ...input, description: '   ' }, 'admin');
      expect(insert.values).toHaveBeenCalledWith(expect.objectContaining({ description: null }));
    });

    it('fails loudly when the insert does not return a row', async () => {
      database.select.mockReturnValueOnce(selectQuery([{ id: 4 }]));
      database.insert.mockReturnValueOnce(insertQuery([]));

      await expect(makeService().create(input, 'admin')).rejects.toThrow(
        'Event insert did not return a row',
      );
    });
  });

  describe('update', () => {
    it('rejects members without Team Admin access', async () => {
      authorization.allows.mockResolvedValue(false);

      await expect(makeService().update(7, { name: 'Renamed' }, 'member')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(database.update).not.toHaveBeenCalled();
    });

    it('returns not found for an unknown event', async () => {
      database.select.mockReturnValueOnce(selectQuery([]));

      await expect(makeService().update(99, { name: 'Renamed' }, 'admin')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(database.update).not.toHaveBeenCalled();
    });

    it('rejects an empty set of changes', async () => {
      database.select
        .mockReturnValueOnce(selectQuery([storedEvent]))
        .mockReturnValueOnce(selectQuery([storedEvent]));

      await expect(makeService().update(7, {}, 'admin')).rejects.toThrow(
        'Event changes are required',
      );
      await expect(makeService().update(7, null as never, 'admin')).rejects.toThrow(
        'Event changes are required',
      );
    });

    it('checks a new end time against the stored start time', async () => {
      database.select.mockReturnValueOnce(selectQuery([storedEvent]));

      await expect(
        makeService().update(7, { endsAt: '2026-11-10T20:00:00.000Z' }, 'admin'),
      ).rejects.toThrow('End time must be after start time');
      expect(database.update).not.toHaveBeenCalled();
    });

    it.each([
      ['event type', { eventType: 'party' }, 'Choose a valid event type'],
      ['null event type', { eventType: null }, 'Choose a valid event type'],
      ['hour category', { hourCategory: 'bonus' }, 'Choose a valid hour contribution'],
    ])('rejects an unknown %s', async (_field, body, message) => {
      database.select.mockReturnValueOnce(selectQuery([storedEvent]));

      await expect(makeService().update(7, body as never, 'admin')).rejects.toThrow(message);
    });

    it('rejects moving the event to a season that does not exist', async () => {
      database.select
        .mockReturnValueOnce(selectQuery([storedEvent]))
        .mockReturnValueOnce(selectQuery([]));

      await expect(makeService().update(7, { seasonId: 5 }, 'admin')).rejects.toThrow(
        'Season not found',
      );
      expect(database.update).not.toHaveBeenCalled();
    });

    it('writes only the changed fields and returns the updated event', async () => {
      const update = updateQuery();
      database.select
        .mockReturnValueOnce(selectQuery([storedEvent]))
        .mockReturnValueOnce(selectQuery([{ id: 5 }]))
        .mockReturnValueOnce(selectQuery([event]));
      database.update.mockReturnValueOnce(update);

      await expect(
        makeService().update(
          7,
          {
            seasonId: 5,
            name: ' Saturday build ',
            description: null,
            location: 'Cafeteria',
            eventType: 'extra_meeting',
            hourCategory: 'none',
            startsAt: '2026-11-21T14:00:00.000Z',
            endsAt: '2026-11-21T18:00:00.000Z',
          },
          'admin',
        ),
      ).resolves.toEqual(event);
      expect(update.set).toHaveBeenCalledWith({
        season_id: 5,
        name: 'Saturday build',
        description: null,
        location: 'Cafeteria',
        event_type: 'extra_meeting',
        hour_category: 'none',
        starts_at: new Date('2026-11-21T14:00:00.000Z'),
        ends_at: new Date('2026-11-21T18:00:00.000Z'),
        updated_at: expect.any(Date),
      });
    });
  });

  describe('cancel', () => {
    it('rejects members without Team Admin access', async () => {
      authorization.allows.mockResolvedValue(false);

      await expect(makeService().cancel(7, 'member')).rejects.toBeInstanceOf(ForbiddenException);
      expect(database.update).not.toHaveBeenCalled();
    });

    it('returns not found when no event was cancelled', async () => {
      database.update.mockReturnValueOnce(updateQuery([]));
      database.select.mockReturnValueOnce(selectQuery([]));

      await expect(makeService().cancel(99, 'admin')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('directs managed outreach cancellation to the outreach API', async () => {
      database.update.mockReturnValueOnce(updateQuery([]));
      database.select.mockReturnValueOnce(selectQuery([{ ...event, outreach_capacity: 5 }]));
      await expect(makeService().cancel(7, 'admin')).rejects.toThrow(
        'Manage this opportunity from Outreach',
      );
    });

    it('marks the event cancelled and returns it', async () => {
      const update = updateQuery([{ id: 7 }]);
      const cancelled = { ...event, status: 'cancelled' };
      database.update.mockReturnValueOnce(update);
      database.select.mockReturnValueOnce(selectQuery([cancelled]));

      await expect(makeService().cancel(7, 'admin')).resolves.toEqual(cancelled);
      expect(update.set).toHaveBeenCalledWith({
        status: 'cancelled',
        updated_at: expect.any(Date),
      });
    });
  });
});

it('accepts a venue override and rejects unknown zones and ambiguous API timestamps', () => {
  const service = makeService();
  expect(service.normalizeCreate(input).timeZone).toBeNull();
  expect(service.normalizeCreate({ ...input, timeZone: 'America/Chicago' }).timeZone).toBe(
    'America/Chicago',
  );
  expect(() => service.normalizeCreate({ ...input, timeZone: 'Invalid/Zone' })).toThrow('IANA');
  expect(() => service.normalizeCreate({ ...input, startsAt: '2026-11-10T21:30' })).toThrow(
    'UTC offset',
  );
});
