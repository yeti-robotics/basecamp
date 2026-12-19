import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { okAsync } from 'neverthrow';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessService } from '../access/access.service.js';
import { AUTH } from '../auth/auth.module.js';
import { DatabaseService } from '../database/database.service.js';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { AttendanceModule } from './attendance.module.js';
import { AttendanceService } from './attendance.service.js';
import { AttendanceSettingsService } from './attendance-settings.service.js';

describe('web attendance HTTP routes without the bot module', () => {
  const settings = { setCreditRules: vi.fn(), setPassword: vi.fn() };
  const attendance = {
    signInForWebUser: vi.fn(),
    signOutForWebUser: vi.fn(),
  };
  let app: Awaited<ReturnType<typeof createApp>>;

  async function createApp() {
    const auth = {
      options: {},
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          const cookie = headers.get('cookie');
          return cookie ? { user: { id: cookie }, session: {} } : null;
        },
      },
    };
    const module = await Test.createTestingModule({
      imports: [AttendanceModule, AuthModule.forRoot({ auth, disableControllers: true })],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          BETTER_AUTH_SECRET: 'test-display-secret-longer-than-32-characters',
          DISCORD_BOT_ENABLED: false,
        }),
      )
      .overrideProvider(AUTH)
      .useValue(auth)
      .overrideProvider(DatabaseService)
      .useValue({ db: {} })
      .overrideProvider(AccessService)
      .useValue({ isSuspended: async (id: string) => id === 'session=suspended' })
      .overrideProvider(SeasonAuthorizationService)
      .useValue({
        allows: async (id: string, permission: string) =>
          id === 'session=admin' && permission === 'team.manage',
      })
      .overrideProvider(AttendanceSettingsService)
      .useValue(settings)
      .overrideProvider(AttendanceService)
      .useValue(attendance)
      .compile();
    return module.createNestApplication().init();
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    attendance.signInForWebUser.mockReturnValue(okAsync(undefined));
    attendance.signOutForWebUser.mockReturnValue(okAsync(undefined));
    app = await createApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('restricts credit settings to admins and validates durations and percentages', async () => {
    const rules = { staleMinutes: 180, creditMinutes: 45, meetingPercent: 60 };
    const put = (cookie = 'admin') =>
      request(app.getHttpServer())
        .put('/api/settings/attendance/credit')
        .set('Cookie', `session=${cookie}`);
    await put('member').send(rules).expect(403);
    for (const invalid of [
      { meetingPercent: 0 },
      { meetingPercent: 101 },
      { meetingPercent: 1.5 },
      { creditMinutes: 181 },
      { staleMinutes: 0 },
      { staleMinutes: 1441 },
      { creditMinutes: -1 },
    ])
      await put()
        .send({ ...rules, ...invalid })
        .expect(400);
    expect(settings.setCreditRules).not.toHaveBeenCalled();
    await put().send(rules).expect(204);
    expect(settings.setCreditRules).toHaveBeenCalledWith(rules, 'session=admin');
    await put()
      .send({ ...rules, meetingPercent: null })
      .expect(204);
  });

  it('limits password updates to admins and validates the password before saving', async () => {
    const route = '/api/settings/attendance';
    const api = request(app.getHttpServer());
    const update = () => api.put(`${route}/display-password`);
    await api.get(route).expect(401);
    await api.get(route).set('Cookie', 'session=member').expect(403);
    await update().send({ password: 'password' }).expect(401);
    await update().set('Cookie', 'session=member').send({ password: 'password' }).expect(403);
    for (const password of ['short', '        ', 'x'.repeat(129), null, 12345678]) {
      await update().set('Cookie', 'session=admin').send({ password }).expect(400);
    }
    expect(settings.setPassword).not.toHaveBeenCalled();
    await update().set('Cookie', 'session=admin').send({ password: 'password' }).expect(204);
    expect(settings.setPassword).toHaveBeenCalledWith('password', 'session=admin');
  });

  it('requires an unsuspended session and accepts only a JSON code for that actor', async () => {
    const checkIn = () => request(app.getHttpServer()).post('/api/attendance/check-in');
    await checkIn().send({ code: '0042' }).expect(401);
    await checkIn().set('Cookie', 'session=suspended').send({ code: '0042' }).expect(401);
    await checkIn().set('Cookie', 'session=member').send({ code: '999' }).expect(400);
    await checkIn()
      .set('Cookie', 'session=member')
      .send({ code: '0042', userId: 'other' })
      .expect(400);
    await checkIn().set('Cookie', 'session=member').type('form').send({ code: '0042' }).expect(415);
    expect(attendance.signInForWebUser).not.toHaveBeenCalled();

    await checkIn().set('Cookie', 'session=member').send({ code: '0042' }).expect(201);
    expect(attendance.signInForWebUser).toHaveBeenCalledWith('session=member', '0042');
  });

  it('applies a shared five-attempt limit across check-in and check-out per account', async () => {
    const post = (route: string, cookie = 'session=member') =>
      request(app.getHttpServer())
        .post(`/api/attendance/${route}`)
        .set('Cookie', cookie)
        .send({ code: '0042' });

    for (const route of ['check-in', 'check-out', 'check-in', 'check-out', 'check-in']) {
      await post(route).expect(201);
    }
    await post('check-out').expect(429);
    expect(attendance.signOutForWebUser).toHaveBeenCalledTimes(2);
    await post('check-out', 'session=other').expect(201);
  });
});
