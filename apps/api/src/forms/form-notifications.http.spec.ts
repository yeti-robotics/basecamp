import { Test } from '@nestjs/testing';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FORM_SECRET_HEADER,
  FormNotificationsController,
} from './form-notifications.controller.js';
import { FormNotificationsService } from './form-notifications.service.js';

describe('form notification HTTP route', () => {
  const notifications = { notify: vi.fn() };
  let app: Awaited<ReturnType<typeof createApp>>;

  async function createApp() {
    // No request carries a session: the route must work for an Apps Script trigger.
    const auth = { options: {}, api: { getSession: async () => null } };
    const module = await Test.createTestingModule({
      imports: [AuthModule.forRoot({ auth, disableControllers: true })],
      controllers: [FormNotificationsController],
      providers: [{ provide: FormNotificationsService, useValue: notifications }],
    }).compile();
    return module.createNestApplication().init();
  }

  beforeEach(async () => {
    notifications.notify.mockReset().mockResolvedValue(undefined);
    app = await createApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('accepts a form submission without a session and passes the secret header', async () => {
    const body = { formTitle: 'Sponsor interest', fieldLabel: 'Company', fieldValue: 'Acme' };

    await request(app.getHttpServer())
      .post('/api/form-notifications')
      .set(FORM_SECRET_HEADER, 'shared-secret')
      .send(body)
      .expect(204);

    expect(notifications.notify).toHaveBeenCalledWith('shared-secret', body);
  });

  it.each([
    ['a missing field', { formTitle: 'Sponsor interest', fieldLabel: 'Company' }],
    ['an unknown field', { formTitle: 'F', fieldLabel: 'L', fieldValue: 'V', extra: 'x' }],
    ['a blank title', { formTitle: '  ', fieldLabel: 'L', fieldValue: 'V' }],
    ['an oversized answer', { formTitle: 'F', fieldLabel: 'L', fieldValue: 'x'.repeat(1025) }],
  ])('rejects %s before notifying', async (_case, body) => {
    await request(app.getHttpServer())
      .post('/api/form-notifications')
      .set(FORM_SECRET_HEADER, 'shared-secret')
      .send(body)
      .expect(400);
    expect(notifications.notify).not.toHaveBeenCalled();
  });
});
