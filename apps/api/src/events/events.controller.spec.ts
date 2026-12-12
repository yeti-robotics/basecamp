import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthModule, type UserSession } from '@thallesp/nestjs-better-auth';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessService } from '../access/access.service.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';

const events = {
  list: vi.fn(),
  create: vi.fn(),
  previewRecurring: vi.fn(),
  publishRecurring: vi.fn(),
  update: vi.fn(),
  cancel: vi.fn(),
};
const session = { user: { id: 'user-1' }, session: {} } as UserSession;

function makeController() {
  return new EventsController(events as never);
}

describe('EventsController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists events for any signed-in member', async () => {
    events.list.mockResolvedValue([event]);
    await expect(makeController().list()).resolves.toEqual([event]);
  });

  it('passes the authenticated user identity into create, update, and cancel actions', async () => {
    const input = {
      seasonId: 4,
      name: event.name,
      location: event.location,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      eventType: 'meeting' as const,
      hourCategory: 'meeting' as const,
    };
    events.create.mockResolvedValue(event);
    events.update.mockResolvedValue(event);
    events.cancel.mockResolvedValue({ ...event, status: 'cancelled' });

    await expect(makeController().create(session, input)).resolves.toEqual(event);
    await expect(makeController().update(session, 7, { name: 'Renamed' })).resolves.toEqual(event);
    await expect(makeController().cancel(session, 7)).resolves.toMatchObject({
      status: 'cancelled',
    });
    expect(events.create).toHaveBeenCalledWith(input, 'user-1');
    expect(events.update).toHaveBeenCalledWith(7, { name: 'Renamed' }, 'user-1');
    expect(events.cancel).toHaveBeenCalledWith(7, 'user-1');
  });

  it('uses the session identity to preview and publish recurring meetings', async () => {
    const schedule = { seasonId: 4 };
    await makeController().previewRecurring(session, schedule);
    await makeController().publishRecurring(session, schedule);
    expect(events.previewRecurring).toHaveBeenCalledWith(schedule, 'user-1');
    expect(events.publishRecurring).toHaveBeenCalledWith(schedule, 'user-1');
  });
});

describe('EventsController authentication over HTTP', () => {
  let app: INestApplication;
  const auth = { options: {}, api: { getSession: vi.fn() } };
  const access = { isSuspended: vi.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule.forRoot({ auth, disableControllers: true })],
      controllers: [EventsController],
      providers: [
        { provide: EventsService, useValue: events },
        { provide: AccessService, useValue: access },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    auth.api.getSession.mockResolvedValue(session);
    access.isSuspended.mockResolvedValue(false);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns 401 when the session has no actor identity', async () => {
    auth.api.getSession.mockResolvedValue({ user: {}, session: {} });

    await request(app.getHttpServer()).post('/api/events/7/cancel').expect(401);
    expect(events.cancel).not.toHaveBeenCalled();
  });

  it('passes the session actor into the cancellation', async () => {
    events.cancel.mockResolvedValue({ ...event, status: 'cancelled' });

    await request(app.getHttpServer())
      .post('/api/events/7/cancel')
      .send({ authUserId: 'other-user' })
      .expect(201, { ...event, status: 'cancelled' });
    expect(events.cancel).toHaveBeenCalledWith(7, 'user-1');
  });
});

const event = {
  id: 7,
  seasonId: 4,
  name: 'Weekly build meeting',
  location: 'Robotics lab',
  startsAt: '2026-11-10T21:30:00.000Z',
  endsAt: '2026-11-11T00:00:00.000Z',
  status: 'scheduled',
};
