import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { AccessController } from './access.controller.js';
import { AccessService } from './access.service.js';

describe('AccessController', () => {
  let app: INestApplication;
  const auth = { options: {}, api: { getSession: vi.fn() } };
  const access = { isSuspended: vi.fn(), suspend: vi.fn(), restore: vi.fn() };
  const authorization = { allows: vi.fn() };
  const userPath = '/api/access/users/member-1';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule.forRoot({ auth, disableControllers: true })],
      controllers: [AccessController],
      providers: [
        { provide: AccessService, useValue: access },
        { provide: SeasonAuthorizationService, useValue: authorization },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    auth.api.getSession.mockResolvedValue({ user: { id: 'admin-1' }, session: {} });
    access.isSuspended.mockResolvedValue(false);
    authorization.allows.mockResolvedValue(true);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns 401 for a missing session before checking permissions or changing an account', async () => {
    auth.api.getSession.mockResolvedValue(null);

    await request(app.getHttpServer()).post(`${userPath}/suspend`).expect(401);
    await request(app.getHttpServer()).post(`${userPath}/restore`).expect(401);
    expect(authorization.allows).not.toHaveBeenCalled();
    expect(access.suspend).not.toHaveBeenCalled();
    expect(access.restore).not.toHaveBeenCalled();
  });

  it('returns 401 for a suspended actor before checking permissions or changing an account', async () => {
    access.isSuspended.mockResolvedValue(true);

    await request(app.getHttpServer()).post(`${userPath}/suspend`).expect(401);
    await request(app.getHttpServer()).post(`${userPath}/restore`).expect(401);
    expect(authorization.allows).not.toHaveBeenCalled();
    expect(access.suspend).not.toHaveBeenCalled();
    expect(access.restore).not.toHaveBeenCalled();
  });

  it('requires Team Admin permission to suspend or restore an account', async () => {
    auth.api.getSession.mockResolvedValue({ user: { id: 'member-2' }, session: {} });
    authorization.allows.mockResolvedValue(false);

    await request(app.getHttpServer()).post(`${userPath}/suspend`).expect(403);
    await request(app.getHttpServer()).post(`${userPath}/restore`).expect(403);
    expect(authorization.allows).toHaveBeenCalledWith('member-2', 'team.manage');
    expect(access.suspend).not.toHaveBeenCalled();
    expect(access.restore).not.toHaveBeenCalled();
  });

  it('passes the session Team Admin into both account mutations', async () => {
    await request(app.getHttpServer())
      .post(`${userPath}/suspend`)
      .send({ reason: 'Left the team', actorId: 'someone-else' })
      .expect(201, { userId: 'member-1', suspended: true });
    await request(app.getHttpServer())
      .post(`${userPath}/restore`)
      .expect(201, { userId: 'member-1', suspended: false });
    expect(authorization.allows).toHaveBeenCalledWith('admin-1', 'team.manage');
    expect(access.suspend).toHaveBeenCalledWith('admin-1', 'member-1', 'Left the team');
    expect(access.restore).toHaveBeenCalledWith('admin-1', 'member-1');
  });
});
