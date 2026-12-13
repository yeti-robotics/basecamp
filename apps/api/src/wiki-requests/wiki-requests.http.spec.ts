import { Test } from '@nestjs/testing';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WIKI_REQUESTS_SECRET_HEADER, WikiRequestsController } from './wiki-requests.controller.js';
import { WikiRequestsService } from './wiki-requests.service.js';

describe('wiki request HTTP route', () => {
  const wikiRequests = { announce: vi.fn() };
  let app: Awaited<ReturnType<typeof createApp>>;

  async function createApp() {
    // No request carries a session: the route must work for an Apps Script trigger.
    const auth = { options: {}, api: { getSession: async () => null } };
    const module = await Test.createTestingModule({
      imports: [AuthModule.forRoot({ auth, disableControllers: true })],
      controllers: [WikiRequestsController],
      providers: [{ provide: WikiRequestsService, useValue: wikiRequests }],
    }).compile();
    return module.createNestApplication().init();
  }

  beforeEach(async () => {
    wikiRequests.announce.mockReset().mockResolvedValue(undefined);
    app = await createApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('accepts a wiki request without a session and passes the secret header', async () => {
    const body = { pageTitle: 'Swerve module maintenance' };

    await request(app.getHttpServer())
      .post('/api/wiki-requests')
      .set(WIKI_REQUESTS_SECRET_HEADER, 'shared-secret')
      .send(body)
      .expect(204);

    expect(wikiRequests.announce).toHaveBeenCalledWith('shared-secret', body);
  });

  it.each([
    ['a missing page title', {}],
    ['an unknown field', { pageTitle: 'Swerve', extra: 'x' }],
    ['a blank page title', { pageTitle: '  ' }],
    ['an oversized page title', { pageTitle: 'x'.repeat(257) }],
  ])('rejects %s before announcing', async (_case, body) => {
    await request(app.getHttpServer())
      .post('/api/wiki-requests')
      .set(WIKI_REQUESTS_SECRET_HEADER, 'shared-secret')
      .send(body)
      .expect(400);
    expect(wikiRequests.announce).not.toHaveBeenCalled();
  });
});
