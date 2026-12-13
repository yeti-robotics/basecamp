import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { AUTH } from '../src/auth/auth.module.js';
import { AuthHttpModule } from '../src/auth/auth-http.module.js';
import { DiscordAdmissionService } from '../src/auth/discord-admission.service.js';
import type { Auth } from '../src/auth.js';
import { createAuth } from '../src/auth.js';
import { configureTrustedProxy, dashboardSecurity } from '../src/configure-http.js';
import { type AppDatabase, DatabaseService } from '../src/database/database.service.js';

vi.mock('../src/auth/team-admission.js', () => ({
  confirmLogin: async () => true,
  readAdmissionSettings: async () => ({ policy: 'guild', guildId: '408711970305474560' }),
  guildDenialCount: async () => 0,
}));

vi.mock('../src/seasons/ensure-season-membership.js', () => ({
  ensureSeasonMembership: vi.fn(),
}));

vi.mock('@better-auth/drizzle-adapter', async () => {
  const { memoryAdapter } = await import('better-auth/adapters/memory');
  return {
    drizzleAdapter: () => memoryAdapter({ user: [], session: [], account: [], verification: [] }),
  };
});

const settings = {
  BETTER_AUTH_SECRET: 'test-secret-at-least-thirty-two-characters',
  BETTER_AUTH_URL: 'http://localhost:8000',
};
const discordProfile = {
  id: '123456789012345678',
  username: 'discord-user',
  global_name: 'Discord User',
  discriminator: '0',
  avatar: null,
  email: 'member@example.org',
  verified: true,
};

describe('Discord OAuth admission callback', () => {
  let app: NestExpressApplication;
  let fetcher: Mock<typeof fetch>;
  let auth: Auth;
  let member: boolean;

  beforeEach(async () => {
    member = false;
    fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === 'https://discord.com/api/oauth2/token') {
        return new Response(
          JSON.stringify({
            access_token: 'oauth-user-token',
            token_type: 'Bearer',
            expires_in: 3600,
            refresh_token: 'oauth-refresh-token',
            scope: 'identify email guilds.members.read',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === 'https://discord.com/api/users/@me') {
        return new Response(JSON.stringify(discordProfile), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === 'https://discord.com/api/v10/users/@me/guilds/408711970305474560/member') {
        if (member) return Response.json({ user: { id: discordProfile.id } });
        return new Response(null, { status: 404 });
      }
      return new Response(null, { status: 500 });
    });
    vi.stubGlobal('fetch', fetcher);

    const config = new ConfigService(settings);
    const admission = new DiscordAdmissionService(vi.fn(), fetcher);
    auth = createAuth(
      {
        select: () => ({ from: () => ({ limit: async () => [] }) }),
        transaction: async (run: (tx: object) => Promise<void>) => run({ execute: vi.fn() }),
      } as unknown as AppDatabase,
      config,
      admission,
      {
        isDiscordIdentitySuspended: async () => false,
      },
      { clientId: 'test-client-id', clientSecret: 'test-client-secret', pendingVersion: null },
      { confirm: vi.fn(), isCurrent: async () => true },
    );
    const module = await Test.createTestingModule({ imports: [AuthHttpModule] })
      .overrideProvider(AUTH)
      .useValue(auth)
      .overrideProvider(DatabaseService)
      .useValue({})
      .compile();
    app = module.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      logger: false,
    });
    app.use(dashboardSecurity(settings.BETTER_AUTH_URL));
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllGlobals();
  });

  it('separates session limits behind a trusted dashboard and ignores spoofed identity headers', async () => {
    configureTrustedProxy(app, new ConfigService({ ATTENDANCE_TRUSTED_PROXY: 'loopback' }));
    const context = await auth.$context;
    Object.assign(context.rateLimit, { enabled: true, max: 1, window: 60 });
    const check = (ip: string, supplied: string) =>
      request(app.getHttpServer())
        .get('/api/auth/get-session')
        .set('X-Forwarded-For', ip)
        .set('X-Basecamp-Client-IP', supplied);
    await check('192.0.2.1', '192.0.2.99').expect(200);
    await check('192.0.2.1', '192.0.2.98').expect(429);
    await check('192.0.2.2', '192.0.2.99').expect(200);
    configureTrustedProxy(app, new ConfigService({ ATTENDANCE_TRUSTED_PROXY: '10.0.0.0/8' }));
    await check('192.0.2.3', '192.0.2.3').expect(200);
    await check('192.0.2.4', '192.0.2.4').expect(429);
  });

  async function signIn() {
    const start = await request(app.getHttpServer())
      .post('/api/auth/sign-in/social')
      .send({ provider: 'discord', callbackURL: 'http://localhost:3000/' })
      .expect(200);
    const authorizationUrl = new URL(start.body.url as string);
    const scopes = authorizationUrl.searchParams.get('scope')?.split(' ') ?? [];
    expect(scopes).toContain('guilds.members.read');
    expect(scopes).not.toContain('bot');

    const state = authorizationUrl.searchParams.get('state');
    expect(state).toBeTruthy();
    const stateCookies = start.headers['set-cookie'];
    expect(stateCookies).toBeInstanceOf(Array);
    const cookies = Array.isArray(stateCookies)
      ? stateCookies.map((cookie: string) => cookie.split(';')[0]).join('; ')
      : '';
    const callback = await request(app.getHttpServer())
      .get(`/api/auth/callback/discord?code=authorization-code&state=${encodeURIComponent(state!)}`)
      .set('Cookie', cookies);

    return callback;
  }

  it('leaves a due session unchanged until the browser POST receives the renewed cookie', async () => {
    member = true;
    const callback = await signIn();
    const cookies = callback.headers['set-cookie'];
    if (!Array.isArray(cookies)) throw new Error('Missing OAuth cookies');
    const cookie = cookies.find((entry: string) => entry.includes('session_token='))!.split(';')[0];
    const { adapter } = await auth.$context;
    const [stored] = await adapter.findMany<{ id: string }>({ model: 'session' });
    const where = [{ field: 'id', value: stored.id }];
    const expiresAt = new Date(Date.now() + 60_000);
    await adapter.update({ model: 'session', where, update: { expiresAt } });
    const read = await request(app.getHttpServer())
      .get('/api/auth/get-session')
      .set('Cookie', cookie)
      .expect(200);
    expect(read.body.needsRefresh).toBe(true);
    expect(read.headers['set-cookie']).toBeUndefined();
    expect(
      (await adapter.findOne<{ expiresAt: Date }>({ model: 'session', where }))?.expiresAt,
    ).toEqual(expiresAt);
    const renew = () =>
      request(app.getHttpServer()).post('/api/auth/get-session').set('Cookie', cookie);
    await renew().set('Origin', 'https://other.example.org').send({}).expect(403);
    const refreshed = await renew().set('Origin', settings.BETTER_AUTH_URL).send({}).expect(200);
    expect(refreshed.headers['set-cookie']).toEqual(
      expect.arrayContaining([expect.stringMatching(/session_token=.*HttpOnly/i)]),
    );
    expect(Date.parse(refreshed.body.session.expiresAt)).toBeGreaterThan(+expiresAt);
  });

  it('encrypts Discord tokens at rest and decrypts access tokens for membership checks', async () => {
    member = true;
    await signIn();
    const { adapter } = await auth.$context;
    const [stored] = await adapter.findMany<{
      id: string;
      userId: string;
      accessToken: string;
      refreshToken: string;
    }>({ model: 'account' });
    expect(stored.accessToken).toBeTruthy();
    expect(stored.refreshToken).toBeTruthy();
    expect(stored.accessToken).not.toContain('oauth-user-token');
    expect(stored.refreshToken).not.toContain('oauth-refresh-token');
    const body = { accountId: stored.id, userId: stored.userId };
    expect((await auth.api.getAccessToken({ body })).accessToken).toBe('oauth-user-token');
    await adapter.update({
      model: 'account',
      where: [{ field: 'id', value: stored.id }],
      update: { accessTokenExpiresAt: new Date(0) },
    });
    expect((await auth.api.getAccessToken({ body })).accessToken).toBe('oauth-user-token');
    const refresh = fetcher.mock.calls
      .filter(([input]) => String(input).includes('/oauth2/token'))
      .at(-1);
    const params = new URLSearchParams(String(refresh?.[1]?.body));
    expect(params.get('refresh_token')).toBe('oauth-refresh-token');
    const [updated] = await adapter.findMany<{ accessToken: string; refreshToken: string }>({
      model: 'account',
    });
    expect(updated.accessToken).not.toBe(stored.accessToken);
    expect(updated.refreshToken).not.toBe(stored.refreshToken);
    expect(JSON.stringify(updated)).not.toContain('oauth-user-token');
    expect(JSON.stringify(updated)).not.toContain('oauth-refresh-token');
  });

  it('does not provision a user or session for a nonmember OAuth callback', async () => {
    const callback = await signIn();
    const membershipCall = fetcher.mock.calls.find(([input]) =>
      String(input).includes('/users/@me/guilds/408711970305474560/member'),
    );
    expect(membershipCall).toBeDefined();
    const headers = (membershipCall?.[1] as RequestInit | undefined)?.headers;
    const authorization =
      headers instanceof Headers
        ? headers.get('Authorization')
        : (headers as Record<string, string> | undefined)?.Authorization;
    expect(authorization).toBe('Bearer oauth-user-token');
    const callbackCookies = callback.headers['set-cookie'];
    expect(Array.isArray(callbackCookies) ? callbackCookies.join(';') : '').not.toMatch(
      /session_token=/i,
    );

    const context = await auth.$context;
    expect(await context.adapter.findMany({ model: 'user' })).toHaveLength(0);
    expect(await context.adapter.findMany({ model: 'account' })).toHaveLength(0);
    expect(await context.adapter.findMany({ model: 'session' })).toHaveLength(0);
  });
});
