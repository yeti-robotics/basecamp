import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  confirmLogin: vi.fn().mockResolvedValue(true),
  admin: vi.fn(),
  betterAuth: vi.fn(),
  customSession: vi.fn(),
  drizzleAdapter: vi.fn(),
}));

vi.mock('./team-admission.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./team-admission.js')>()),
  guildDenialCount: vi.fn().mockResolvedValue(0),
  readAdmissionSettings: vi
    .fn()
    .mockResolvedValue({ policy: 'guild', guildId: '408711970305474560' }),
  confirmLogin: mocks.confirmLogin,
}));

vi.mock('better-auth', () => ({ betterAuth: mocks.betterAuth }));
vi.mock('better-auth/plugins', () => ({
  admin: mocks.admin,
  customSession: mocks.customSession,
}));
vi.mock('@better-auth/drizzle-adapter', () => ({ drizzleAdapter: mocks.drizzleAdapter }));
vi.mock('../seasons/ensure-season-membership.js', () => ({
  ensureSeasonMembership: vi.fn(),
}));

import { AccessService } from '../access/access.service.js';
import { DatabaseService } from '../database/database.service.js';
import * as authSchema from '../database/schema/auth.js';
import { ensureSeasonMembership } from '../seasons/ensure-season-membership.js';
import { AUTH, AuthModule, DISCORD_ADMISSION } from './auth.module.js';
import { DiscordOAuthSettings } from './discord-oauth-settings.js';

const credentials = {
  clientId: 'test-client-id',
  clientSecret: 'test-client-secret',
  pendingVersion: 'trial',
};
const oauth = {
  isCurrent: vi.fn().mockResolvedValue(true),
  load: vi.fn().mockResolvedValue(credentials),
  confirm: vi.fn(),
};

const validSettings = {
  BETTER_AUTH_SECRET: 'test-secret-at-least-thirty-two-characters',
  BETTER_AUTH_URL: 'http://localhost:3000',
};
const admission = { verify: vi.fn() };
const access = { isDiscordIdentitySuspended: vi.fn() };

describe('AuthModule', () => {
  const deleted = vi.fn();
  const tx = { execute: vi.fn() };
  const database = {
    db: {
      select: () => ({ from: () => ({ limit: async () => [] }) }),
      transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
      delete: vi.fn(() => ({ where: deleted })),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.admin.mockReturnValue({ kind: 'admin-plugin' });
    mocks.drizzleAdapter.mockReturnValue({ kind: 'drizzle-adapter' });
    mocks.betterAuth.mockReturnValue({ kind: 'auth-instance' });
    admission.verify.mockResolvedValue('allowed');
    access.isDiscordIdentitySuspended.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  async function makeModule(settings: Record<string, string>) {
    return Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true }), AuthModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(settings))
      .overrideProvider(DatabaseService)
      .useValue(database)
      .overrideProvider(DiscordOAuthSettings)
      .useValue(oauth)
      .overrideProvider(DISCORD_ADMISSION)
      .useValue(admission)
      .overrideProvider(AccessService)
      .useValue(access)
      .compile();
  }

  async function validatedCallback() {
    await makeModule(validSettings);
    const options = mocks.betterAuth.mock.calls[0][0];
    const ctx = { request: new Request('https://example.org/api/auth/callback/discord') };
    await options.user.validateUserInfo(
      {
        source: {
          method: 'oauth',
          action: 'sign-in',
          oauth: {
            providerId: 'discord',
            profile: {
              id: '123456789012345678',
              basecampAdmissionResult: 'allowed',
              basecampGuildId: '408711970305474560',
              basecampGuildDenials: 0,
            },
          },
        },
      },
      ctx,
    );
    return { options, ctx };
  }

  it('removes the unissued session when permission changes during OAuth', async () => {
    const { options, ctx } = await validatedCallback();
    mocks.confirmLogin.mockResolvedValueOnce(false);
    await expect(
      options.databaseHooks.session.create.after(
        { id: 'unissued', userId: 'returning-mentor' },
        ctx,
      ),
    ).rejects.toMatchObject({ status: 'FORBIDDEN' });
    expect(database.db.delete).toHaveBeenCalledWith(authSchema.session);
    expect(deleted).toHaveBeenCalledOnce();
    expect(oauth.confirm).not.toHaveBeenCalled();
    expect(ensureSeasonMembership).not.toHaveBeenCalled();
  });

  it('removes the session when the loaded credentials have been retired', async () => {
    const { options, ctx } = await validatedCallback();
    oauth.confirm.mockRejectedValueOnce(new Error('retired'));
    await expect(
      options.databaseHooks.session.create.after({ userId: 'admin', id: 'fresh' }, ctx),
    ).rejects.toThrow('retired');
    expect(deleted).toHaveBeenCalledOnce();
    expect(ensureSeasonMembership).not.toHaveBeenCalled();
  });

  it('enrolls OAuth sessions through the shared, timezone-aware enrollment path', async () => {
    const { options, ctx } = await validatedCallback();
    await options.databaseHooks.session.create.after(
      { userId: 'returning-mentor', id: 'fresh' },
      ctx,
    );
    expect(oauth.confirm).toHaveBeenCalledWith(tx, 'returning-mentor', 'trial', 'fresh');

    expect(ensureSeasonMembership).toHaveBeenCalledWith(
      database.db,
      expect.any(Function),
      'returning-mentor',
      expect.any(Date),
      'America/New_York',
    );
  });

  it('skips sign-in enrollment when creating an impersonated session', async () => {
    await makeModule(validSettings);
    const options = mocks.betterAuth.mock.calls[0][0];
    await options.databaseHooks.session.create.after({
      userId: 'target',
      impersonatedBy: 'maintainer',
    });
    expect(oauth.confirm).not.toHaveBeenCalled();
    expect(ensureSeasonMembership).not.toHaveBeenCalled();
  });

  it('exposes local impersonation only to the approved account outside a switched session', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    await makeModule({ ...validSettings, BASECAMP_LOCAL_IMPERSONATION: 'true' });
    const addCapability = mocks.customSession.mock.calls[0][0];
    const user = { role: 'local_maintainer' };
    await expect(addCapability({ user, session: {} })).resolves.toMatchObject({
      canImpersonate: true,
    });
    await expect(
      addCapability({ user, session: { impersonatedBy: 'operator' } }),
    ).resolves.toMatchObject({ canImpersonate: false });
    await expect(addCapability({ user: { role: 'admin' }, session: {} })).resolves.toMatchObject({
      canImpersonate: false,
    });
    const { roles } = mocks.admin.mock.calls[0][0];
    expect(roles.local_maintainer.statements).toEqual({ user: ['impersonate'] });
    expect(roles.admin.statements.user).not.toContain('impersonate');
  });

  it.each([
    { nodeEnv: 'production', url: 'http://localhost:3000' },
    { nodeEnv: 'development', url: 'https://basecamp.example.test' },
  ])('does not grant impersonation under $nodeEnv at $url', async ({ nodeEnv, url }) => {
    vi.stubEnv('NODE_ENV', nodeEnv);
    await makeModule({
      ...validSettings,
      BETTER_AUTH_URL: url,
      BASECAMP_LOCAL_IMPERSONATION: 'true',
    });
    expect(mocks.admin.mock.calls[0][0].roles.local_maintainer).toBeUndefined();
    expect(mocks.customSession).not.toHaveBeenCalled();
  });

  it('builds Better Auth with the injected Drizzle client and auth schema', async () => {
    const module = await makeModule(validSettings);
    expect(module.get(AUTH)).toEqual({ kind: 'auth-instance' });
    expect(mocks.drizzleAdapter).toHaveBeenCalledWith(database.db, {
      provider: 'pg',
      schema: authSchema,
    });
    expect(mocks.betterAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: validSettings.BETTER_AUTH_URL,
        secret: validSettings.BETTER_AUTH_SECRET,
        database: { kind: 'drizzle-adapter' },
        account: { encryptOAuthTokens: true, accountLinking: { disableImplicitLinking: true } },
        emailAndPassword: { enabled: false },
        socialProviders: {
          discord: {
            clientId: credentials.clientId,
            clientSecret: credentials.clientSecret,
            scope: ['identify', 'email', 'guilds.members.read'],
            getUserInfo: expect.any(Function),
            mapProfileToUser: expect.any(Function),
          },
        },
        user: { validateUserInfo: expect.any(Function) },
        plugins: [{ kind: 'admin-plugin' }],
      }),
    );
    const options = mocks.betterAuth.mock.calls[0][0];
    const getUserInfo = options.socialProviders.discord.getUserInfo;
    const profile = {
      id: '123456789012345678',
      username: 'discord-user',
      global_name: 'Discord User',
      discriminator: '0',
      avatar: 'avatar-hash',
      email: null,
      verified: false,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => profile }));
    const info = await getUserInfo({ accessToken: 'user-oauth-token' });
    expect(admission.verify).toHaveBeenCalledWith(
      'user-oauth-token',
      profile.id,
      '408711970305474560',
    );
    expect(info).toMatchObject({
      user: {
        name: 'Discord User',
        email: `discord-${profile.id}@users.invalid`,
        emailVerified: false,
        image: `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png`,
      },
      data: {
        id: profile.id,
        basecampAdmissionResult: 'allowed',
        basecampGuildId: '408711970305474560',
        basecampGuildDenials: 0,
      },
    });

    const validateUserInfo = options.user.validateUserInfo;
    await expect(
      validateUserInfo(
        {
          user: {},
          source: {
            method: 'oauth',
            action: 'create-user',
            oauth: {
              providerId: 'discord',
              profile: {
                id: profile.id,
                basecampAdmissionResult: 'allowed',
                basecampGuildId: '408711970305474560',
                basecampGuildDenials: 0,
              },
            },
          },
        },
        {},
      ),
    ).resolves.toBeUndefined();
    await module.close();
  });

  it.each(['create-user', 'sign-in', 'link-account'] as const)(
    'rejects a nonmember before Better Auth can %s',
    async (action) => {
      admission.verify.mockResolvedValue('denied');
      const module = await makeModule(validSettings);
      const validateUserInfo = mocks.betterAuth.mock.calls[0][0].user.validateUserInfo;
      await expect(
        validateUserInfo(
          {
            user: {},
            source: {
              method: 'oauth',
              action,
              oauth: {
                providerId: 'discord',
                profile: { id: '123456789012345678', basecampAdmissionResult: 'denied' },
              },
            },
          },
          {},
        ),
      ).resolves.toMatchObject({ error: expect.any(String) });
      await module.close();
    },
  );

  it.each(['sign-in', 'link-account', 'create-user'])(
    'blocks %s on a retired OAuth client',
    async (action) => {
      const module = await makeModule(validSettings);
      oauth.isCurrent.mockResolvedValueOnce(false);
      const source = {
        method: 'oauth',
        action,
        oauth: {
          providerId: 'discord',
          profile: { id: '123456789012345678', basecampAdmissionResult: 'allowed' },
        },
      };
      await expect(
        mocks.betterAuth.mock.calls[0][0].user.validateUserInfo({ source }, {}),
      ).resolves.toMatchObject({ error: 'discord_credentials_changed' });
      await module.close();
    },
  );

  it('rejects Discord admission outages and malformed profiles without falling back to email', async () => {
    admission.verify.mockResolvedValue('unavailable');
    const module = await makeModule(validSettings);
    const validateUserInfo = mocks.betterAuth.mock.calls[0][0].user.validateUserInfo;
    const source = {
      method: 'oauth',
      action: 'sign-in',
      oauth: {
        providerId: 'discord',
        profile: {
          id: '123456789012345678',
          email: 'member@example.org',
          basecampAdmissionResult: 'unavailable',
        },
      },
    };
    await expect(validateUserInfo({ user: {}, source }, {})).resolves.toMatchObject({
      error: 'discord_admission_unavailable',
      errorDescription: expect.stringContaining('reconnect Discord'),
    });
    await expect(
      validateUserInfo(
        {
          user: { email: 'member@example.org' },
          source: { ...source, oauth: { providerId: 'discord', profile: {} } },
        },
        {},
      ),
    ).resolves.toMatchObject({ error: expect.any(String) });
    expect(admission.verify).not.toHaveBeenCalled();
    await module.close();
  });

  it('rejects sign-in for a suspended local account even when Discord membership is valid', async () => {
    access.isDiscordIdentitySuspended.mockResolvedValue(true);
    const module = await makeModule(validSettings);
    const validateUserInfo = mocks.betterAuth.mock.calls[0][0].user.validateUserInfo;
    await expect(
      validateUserInfo(
        {
          user: {},
          source: {
            method: 'oauth',
            action: 'sign-in',
            oauth: {
              providerId: 'discord',
              profile: {
                id: '123456789012345678',
                basecampAdmissionResult: 'allowed',
                basecampGuildId: '408711970305474560',
                basecampGuildDenials: 0,
              },
            },
          },
        },
        {},
      ),
    ).resolves.toMatchObject({ error: 'basecamp_account_suspended' });
    await module.close();
  });

  it('does not use Discord admission for other identity providers', async () => {
    const module = await makeModule(validSettings);
    const validateUserInfo = mocks.betterAuth.mock.calls[0][0].user.validateUserInfo;
    await expect(
      validateUserInfo(
        {
          user: {},
          source: { method: 'oauth', action: 'create-user', oauth: { providerId: 'google' } },
        },
        {},
      ),
    ).resolves.toBeUndefined();
    expect(admission.verify).not.toHaveBeenCalled();
    await module.close();
  });

  it('maps email-less Discord users to an identifier-derived placeholder', async () => {
    const module = await makeModule(validSettings);
    const mapProfileToUser =
      mocks.betterAuth.mock.calls[0][0].socialProviders.discord.mapProfileToUser;
    expect(
      mapProfileToUser({ id: '123456789012345678', email: null, verified: false }),
    ).toMatchObject({
      email: 'discord-123456789012345678@users.invalid',
      emailVerified: false,
    });
    await module.close();
  });

  it.each([
    ['BETTER_AUTH_SECRET', ''],
    ['BETTER_AUTH_URL', ''],
  ])('requires %s', async (key, value) => {
    const settings = { ...validSettings, [key]: value };
    await expect(makeModule(settings)).rejects.toThrow(`${key} is required`);
    expect(mocks.betterAuth).not.toHaveBeenCalled();
  });

  it.each([['BETTER_AUTH_URL', 'ftp://auth.example.test']])(
    'rejects invalid %s without exposing its value',
    async (key, value) => {
      const settings = { ...validSettings, [key]: value };
      const error = await makeModule(settings).then(
        () => undefined,
        (cause: Error) => cause,
      );
      expect(error?.message).toBe(`${key} must be an HTTP(S) URL`);
      expect(error?.message).not.toContain(value);
      expect(mocks.betterAuth).not.toHaveBeenCalled();
    },
  );

  it('rejects short auth secrets without passing them to Better Auth', async () => {
    const secret = 'too-short-secret';
    await expect(makeModule({ ...validSettings, BETTER_AUTH_SECRET: secret })).rejects.toThrow(
      'BETTER_AUTH_SECRET must contain at least 32 characters',
    );
    expect(mocks.betterAuth).not.toHaveBeenCalled();
  });
});
