import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessService } from '../access/access.service.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { AdmissionController } from './admission.controller.js';
import { AdmissionService } from './admission.service.js';

describe('AdmissionController', () => {
  let app: INestApplication;
  const auth = { options: {}, api: { getSession: vi.fn() } };
  const access = { isSuspended: vi.fn() };
  const authorization = { allows: vi.fn() };
  const admission = {
    status: vi.fn(),
    setPolicy: vi.fn(),
    setServer: vi.fn(),
    stageOAuth: vi.fn(),
    oauthStatus: vi.fn(),
    invite: vi.fn(),
    revoke: vi.fn(),
  };
  const path = '/api/access/admission';
  const actor = { user: { id: 'admin' }, session: { id: 'this-session' } };
  const discordId = '100000000000000018';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule.forRoot({ auth, disableControllers: true })],
      controllers: [AdmissionController],
      providers: [
        { provide: AccessService, useValue: access },
        { provide: SeasonAuthorizationService, useValue: authorization },
        { provide: AdmissionService, useValue: admission },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    auth.api.getSession.mockResolvedValue(actor);
    access.isSuspended.mockResolvedValue(false);
    authorization.allows.mockResolvedValue(true);
  });

  afterAll(async () => {
    await app.close();
  });

  it('requires an active Team Admin viewing as themselves', async () => {
    const server = app.getHttpServer();
    auth.api.getSession.mockResolvedValueOnce(null);
    await request(server).get(path).expect(401);
    access.isSuspended.mockResolvedValueOnce(true);
    await request(server).delete(`${path}/invitations/${discordId}`).expect(401);
    authorization.allows.mockResolvedValueOnce(false);
    await request(server).post(`${path}/invitations`).send({ discordId }).expect(403);
    auth.api.getSession.mockResolvedValueOnce({
      ...actor,
      session: { ...actor.session, impersonatedBy: 'maintainer' },
    });
    await request(server).put(path).send({ policy: 'invite' }).expect(403);
    for (const method of Object.values(admission)) expect(method).not.toHaveBeenCalled();
  });

  it('rejects impersonation and malformed secrets without reflecting the submitted value', async () => {
    const server = app.getHttpServer();
    const url = `${path}/oauth`;
    const pair = { clientId: discordId, clientSecret: 'private-value' };
    auth.api.getSession.mockResolvedValueOnce({
      ...actor,
      session: { ...actor.session, impersonatedBy: 'other' },
    });
    await request(server).put(url).send(pair).expect(403);
    const response = await request(server)
      .put(url)
      .send({ ...pair, clientSecret: 'private-value ' })
      .expect(400);
    expect(response.text).not.toContain(pair.clientSecret);
    expect(admission.stageOAuth).not.toHaveBeenCalled();
    admission.stageOAuth.mockResolvedValueOnce({ pendingClientId: discordId });
    await request(server)
      .put(url)
      .send(pair)
      .expect('Cache-Control', 'private, no-store')
      .expect(200, { pendingClientId: discordId });
  });

  it('rejects unknown policies, forged actor IDs and lossy numeric Discord IDs', async () => {
    const server = app.getHttpServer();
    await request(server)
      .put(`${path}/server`)
      .send({ guildId: Number(discordId) })
      .expect(400);
    await request(server).put(path).send({ policy: 'open' }).expect(400);
    await request(server).put(path).send({ policy: 'invite', actorId: 'alice' }).expect(400);
    await request(server)
      .post(`${path}/invitations`)
      .send({ discordId: Number(discordId) })
      .expect(400);
    await request(server).delete(`${path}/invitations/abc`).expect(400);
    for (const method of Object.values(admission)) expect(method).not.toHaveBeenCalled();
  });
});
