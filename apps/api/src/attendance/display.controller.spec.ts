import { ConfigModule, ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH } from '../auth/auth.module.js';
import { configureTrustedProxy, dashboardSecurity } from '../configure-http.js';
import { DatabaseService } from '../database/database.service.js';
import { AttendanceModule } from './attendance.module.js';

import { AttendanceSettingsService } from './attendance-settings.service.js';

const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const password = 'mentor-configured-password';
const authSecret = 'a-display-session-secret-longer-than-32-chars';
const sessionLifetimeMs = 43_200_000;

function displayCookie(response: request.Response): string {
  const cookies = response.headers['set-cookie'];
  if (!Array.isArray(cookies) || !cookies.length) throw new Error('Missing display cookie');
  return cookies[0];
}

describe('attendance display HTTP API', () => {
  let version: number | null;
  let app: NestExpressApplication;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(async () => {
    version = 1;
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), AttendanceModule],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          ATTENDANCE_TOTP_SECRET: seed,
          BETTER_AUTH_SECRET: authSecret,
        }),
      )
      .overrideProvider(AttendanceSettingsService)
      .useValue({
        verifyPassword: async (candidate: string) => (candidate === password ? version : null),
        currentVersion: async () => version,
      })
      .overrideProvider(AUTH)
      .useValue({ api: {} })
      .overrideProvider(DatabaseService)
      .useValue({ db: {} })
      .compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureTrustedProxy(app, new ConfigService({ ATTENDANCE_TRUSTED_PROXY: 'loopback' }));
    app.use(dashboardSecurity('https://team.example.org'));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  it('rejects cross-origin display login before issuing a cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .set('Origin', 'https://other.example.org')
      .send({ password })
      .expect(403);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
  });

  it('protects the seed with a password and a signed, private display cookie', async () => {
    process.env.NODE_ENV = 'production';
    await request(app.getHttpServer()).get('/api/attendance-display/seed').expect(401);
    const wrong = await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .send({ password: 'wrong' })
      .expect(401);
    expect(wrong.headers['set-cookie']).toBeUndefined();

    const login = await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .send({ password })
      .expect(204);
    const cookie = displayCookie(login);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');

    const response = await request(app.getHttpServer())
      .get('/api/attendance-display/seed')
      .set('Cookie', cookie)
      .expect(200);
    expect(response.body).toEqual({ secret: seed, expiresAt: expect.any(Number) });
    expect(response.headers['cache-control']).toBe('no-store');

    await request(app.getHttpServer())
      .get('/api/attendance-display/seed')
      .set('Cookie', `${cookie.split(';')[0]}x`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/attendance-display/seed')
      .set('Cookie', `${cookie.split(';')[0]}; ${cookie.split(';')[0]}`)
      .expect(401);

    const logout = await request(app.getHttpServer())
      .post('/api/attendance-display/logout')
      .set('Origin', 'https://team.example.org')
      .set('Cookie', cookie)
      .expect(204);
    expect(displayCookie(logout)).toMatch(/^attendance_display=;/);
    await request(app.getHttpServer())
      .get('/api/attendance-display/seed')
      .set('Cookie', displayCookie(logout))
      .expect(401);
  });

  it('revokes both seed and session access on each password change', async () => {
    const client = request.agent(app.getHttpServer());
    for (const nextVersion of [2, 3, null]) {
      await client.post('/api/attendance-display/login').send({ password }).expect(204);
      await client
        .get('/api/attendance-display/session')
        .expect(204)
        .expect('Cache-Control', 'no-store');
      version = nextVersion;
      await client.get('/api/attendance-display/session').expect(401);
      await client.get('/api/attendance-display/seed').expect(401);
    }
  });

  it('keeps an unconfigured display locked', async () => {
    version = null;
    const response = await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .send({ password })
      .expect(409);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('expires an open display session after 12 hours', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const login = await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .send({ password })
      .expect(204);
    const cookie = displayCookie(login);

    now.mockReturnValue(1_000_000 + sessionLifetimeMs);
    await request(app.getHttpServer())
      .get('/api/attendance-display/seed')
      .set('Cookie', cookie)
      .expect(401);
  });

  it('limits password attempts from one source address', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await request(app.getHttpServer())
        .post('/api/attendance-display/login')
        .send({ password: 'wrong' })
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .send({ password })
      .expect(429);
  });

  it('limits each client address independently when the dashboard proxy is trusted', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await request(app.getHttpServer())
        .post('/api/attendance-display/login')
        .set('X-Forwarded-For', '192.0.2.10')
        .send({ password: 'wrong' })
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .set('X-Forwarded-For', '192.0.2.11')
      .send({ password })
      .expect(204);
    await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .set('X-Forwarded-For', '192.0.2.10')
      .send({ password })
      .expect(429);
  });

  it('ignores forged forwarding headers from an untrusted direct client', async () => {
    configureTrustedProxy(app, new ConfigService({ ATTENDANCE_TRUSTED_PROXY: '10.0.0.0/8' }));
    for (let attempt = 0; attempt < 5; attempt++) {
      await request(app.getHttpServer())
        .post('/api/attendance-display/login')
        .set('X-Forwarded-For', `192.0.2.${attempt + 1}`)
        .send({ password: 'wrong' })
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/api/attendance-display/login')
      .set('X-Forwarded-For', '192.0.2.99')
      .send({ password })
      .expect(429);
  });
});
