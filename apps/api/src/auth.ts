import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Auth as BetterAuthInstance, type BetterAuthOptions, betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware, getAuthoritativeSessionFromCtx } from 'better-auth/api';
import { admin, customSession } from 'better-auth/plugins';
import { adminAc, defaultAc, userAc } from 'better-auth/plugins/admin/access';
import type { DiscordProfile } from 'better-auth/social-providers';
import { eq } from 'drizzle-orm';
import { AccessService } from './access/access.service.js';
import { authorizationLock } from './access/authorization-lock.js';
import type { DiscordAdmissionService } from './auth/discord-admission.service.js';
import type { DiscordOAuthSettings } from './auth/discord-oauth-settings.js';
import { discordSeasonAdmission } from './auth/discord-season-admission.js';
import { verifyLinkedDiscordAdmission } from './auth/linked-discord-admission.js';
import {
  canSignInByInvitation,
  confirmLogin,
  guildDenialCount,
  type LoginGrant,
  readAdmissionSettings,
  teamSeasonAdmission,
} from './auth/team-admission.js';
import type { AppDatabase } from './database/database.service.js';
import * as schema from './database/schema/auth.js';
import { readTeamTimeZone } from './database/team-time-zone.js';
import { ensureSeasonMembership } from './seasons/ensure-season-membership.js';

const localMaintainerRole = 'local_maintainer';
const basecampAdmin = defaultAc.newRole({
  ...adminAc.statements,
  user: adminAc.statements.user.filter((action) => action !== 'impersonate'),
});
const localMaintainer = defaultAc.newRole({ user: ['impersonate'] });

function canStartImpersonating({ user, session }: { user: object; session: object }): boolean {
  return (
    'role' in user &&
    typeof user.role === 'string' &&
    user.role.split(',').includes(localMaintainerRole) &&
    !('banned' in user && user.banned === true) &&
    !('impersonatedBy' in session && session.impersonatedBy)
  );
}

function requiredSetting(config: ConfigService, key: string): string {
  const value = config.get<string>(key);
  if (!value?.trim()) {
    throw new Error(`${key} is required`);
  }
  return value;
}

function requiredHttpUrl(config: ConfigService, key: string): URL {
  const setting = requiredSetting(config, key);
  let url: URL;
  try {
    url = new URL(setting);
  } catch {
    throw new Error(`${key} must be an HTTP(S) URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${key} must be an HTTP(S) URL`);
  }
  return url;
}

export function createAuth(
  database: AppDatabase,
  config: ConfigService,
  admission: DiscordAdmissionService,
  access: Pick<AccessService, 'isDiscordIdentitySuspended'>,
  credentials: Awaited<ReturnType<DiscordOAuthSettings['load']>>,
  oauth: Pick<DiscordOAuthSettings, 'confirm' | 'isCurrent'>,
): BetterAuthInstance {
  const logger = new Logger('Auth');
  const secret = requiredSetting(config, 'BETTER_AUTH_SECRET');
  if (secret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET must contain at least 32 characters');
  }

  const baseURL = requiredSetting(config, 'BETTER_AUTH_URL');
  const authUrl = requiredHttpUrl(config, 'BETTER_AUTH_URL');
  const localImpersonationEnabled =
    config.get<string>('BASECAMP_LOCAL_IMPERSONATION') === 'true' &&
    process.env.NODE_ENV !== 'production' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(authUrl.hostname);
  const { clientId, clientSecret, pendingVersion } = credentials;
  const mapDiscordProfileToUser = (profile: DiscordProfile) => {
    const email = typeof profile.email === 'string' ? profile.email.trim() : '';
    return {
      email: email || `discord-${profile.id}@users.invalid`,
      emailVerified: Boolean(email && profile.verified),
    };
  };

  const grants = new WeakMap<Request, LoginGrant>();
  const options: BetterAuthOptions = {
    // Only browser POSTs can deliver a renewed cookie. The development-only
    // customSession plugin replaces get-session with a GET-only endpoint.
    session: { deferSessionRefresh: !localImpersonationEnabled },
    advanced: { ipAddress: { ipAddressHeaders: ['x-basecamp-client-ip'] } },
    account: { encryptOAuthTokens: true, accountLinking: { disableImplicitLinking: true } },
    baseURL,
    secret,
    database: drizzleAdapter(database, {
      provider: 'pg',
      schema,
    }),
    databaseHooks: {
      session: {
        create: {
          after: async (session, ctx) => {
            if (session.impersonatedBy) return;
            const grant = ctx?.request && grants.get(ctx.request);
            try {
              // A retired client must not consume an invitation or restore guild evidence.
              await database.transaction(async (tx) => {
                await tx.execute(authorizationLock());
                if (!grant || !(await confirmLogin(tx, session.userId, grant))) {
                  throw new APIError('FORBIDDEN', {
                    code: 'basecamp_admission_changed',
                    message: 'Admission changed. Sign in again.',
                  });
                }
                await oauth.confirm(tx, session.userId, pendingVersion, session.id);
              });
            } catch (error) {
              await database.delete(schema.session).where(eq(schema.session.id, session.id));
              throw error;
            }
            try {
              await ensureSeasonMembership(
                database,
                teamSeasonAdmission(
                  database,
                  discordSeasonAdmission(database, {
                    verifyLinked: (userId, discordId, guildId) =>
                      verifyLinkedDiscordAdmission(
                        database,
                        auth,
                        admission,
                        userId,
                        discordId,
                        guildId,
                      ),
                  }),
                ),
                session.userId,
                new Date(),
                await readTeamTimeZone(database),
              );
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              logger.error(
                `Could not create a season membership for user ${session.userId}: ${message}`,
              );
            }
          },
        },
      },
    },
    emailAndPassword: {
      enabled: false,
    },
    socialProviders: {
      discord: {
        clientId,
        clientSecret,
        scope: ['identify', 'email', 'guilds.members.read'],
        mapProfileToUser: mapDiscordProfileToUser,
        getUserInfo: async (tokens) => {
          const accessToken = tokens.accessToken?.trim();
          if (!accessToken) return null;

          let response: Response;
          try {
            response = await fetch('https://discord.com/api/users/@me', {
              headers: { Authorization: `Bearer ${accessToken}` },
              signal: AbortSignal.timeout(5_000),
            });
          } catch {
            return null;
          }
          if (!response.ok) return null;

          let rawProfile: unknown;
          try {
            rawProfile = await response.json();
          } catch {
            return null;
          }
          if (
            typeof rawProfile !== 'object' ||
            rawProfile === null ||
            !('id' in rawProfile) ||
            typeof rawProfile.id !== 'string' ||
            !/^\d{17,20}$/.test(rawProfile.id) ||
            !('username' in rawProfile) ||
            typeof rawProfile.username !== 'string'
          ) {
            return null;
          }

          const profile = rawProfile as DiscordProfile;
          const avatar = typeof profile.avatar === 'string' ? profile.avatar : null;
          const discriminator =
            typeof profile.discriminator === 'string' ? profile.discriminator : '0';
          const image =
            avatar === null
              ? `https://cdn.discordapp.com/embed/avatars/${
                  discriminator === '0'
                    ? Number(BigInt(profile.id) >> 22n) % 6
                    : (Number.parseInt(discriminator, 10) || 0) % 5
                }.png`
              : `https://cdn.discordapp.com/avatars/${profile.id}/${avatar}.${avatar.startsWith('a_') ? 'gif' : 'png'}`;
          const { policy, guildId } = await readAdmissionSettings(database);
          const guildDenials =
            policy === 'guild' ? await guildDenialCount(database, profile.id) : undefined;
          const admissionResult =
            policy === 'guild'
              ? await admission.verify(accessToken, profile.id, guildId)
              : 'invite';
          const mappedUser = mapDiscordProfileToUser(profile);

          return {
            user: {
              name: profile.global_name || profile.username || '',
              image,
              ...mappedUser,
            },
            data: {
              ...profile,
              image_url: image,
              basecampAdmissionResult: admissionResult,
              basecampGuildDenials: guildDenials,
              basecampGuildId: guildId,
            },
          };
        },
      },
    },
    user: {
      validateUserInfo: async ({ source }, ctx) => {
        if (source.method !== 'oauth' || source.oauth?.providerId !== 'discord') return;
        const profile = source.oauth.profile;
        const discordId = profile?.id;
        if (!profile || typeof discordId !== 'string' || !/^\d{17,20}$/.test(discordId)) {
          return {
            error: 'discord_identity_unavailable',
            errorDescription: 'Discord did not provide a valid account identity.',
          };
        }

        const result = profile.basecampAdmissionResult;
        if (result === 'invite' || result === 'allowed') {
          if (
            result === 'invite' &&
            (source.action === 'link-account' ||
              !(await canSignInByInvitation(database, discordId)))
          ) {
            return {
              error: 'basecamp_invitation_required',
              errorDescription: 'Ask a Team Admin for a Discord invitation.',
            };
          }
          if (await access.isDiscordIdentitySuspended(discordId)) {
            return {
              error: 'basecamp_account_suspended',
              errorDescription: 'This Basecamp account is suspended. Contact a Team Admin.',
            };
          }
          // Better Auth may persist account changes before the session hook runs.
          if (!(await oauth.isCurrent()))
            return {
              error: 'discord_credentials_changed',
              errorDescription: 'Discord sign-in changed. Try again after the API restarts.',
            };
          if (ctx.request && source.action !== 'link-account') {
            if (result === 'invite') {
              grants.set(ctx.request, { discordId, policy: 'invite' });
            } else if (
              typeof profile.basecampGuildDenials === 'number' &&
              typeof profile.basecampGuildId === 'string'
            ) {
              grants.set(ctx.request, {
                discordId,
                policy: 'guild',
                guildDenials: profile.basecampGuildDenials,
                guildId: profile.basecampGuildId,
              });
            }
          }
          return;
        }
        if (result === 'denied') {
          return {
            error: 'discord_guild_membership_required',
            errorDescription: "Your Discord account must belong to this team's configured server.",
          };
        }
        return {
          error: 'discord_admission_unavailable',
          errorDescription:
            'Basecamp could not verify server membership. Try again later; if this continues, reconnect Discord and grant server-membership access.',
        };
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/admin/impersonate-user') return;
        if (!localImpersonationEnabled) throw APIError.fromStatus('FORBIDDEN');
        const session = await getAuthoritativeSessionFromCtx(ctx);
        if (!session) throw APIError.fromStatus('UNAUTHORIZED');
        if (!canStartImpersonating(session)) throw APIError.fromStatus('FORBIDDEN');
      }),
    },
    plugins: [
      admin({
        roles: {
          admin: basecampAdmin,
          user: userAc,
          ...(localImpersonationEnabled ? { [localMaintainerRole]: localMaintainer } : {}),
        },
        adminRoles: localImpersonationEnabled ? ['admin', localMaintainerRole] : ['admin'],
      }),
      ...(localImpersonationEnabled
        ? [
            customSession(({ user, session }) =>
              Promise.resolve({
                user,
                session,
                canImpersonate: canStartImpersonating({ user, session }),
              }),
            ),
          ]
        : []),
    ],
  };
  const auth = betterAuth(options);
  return auth;
}

export type Auth = BetterAuthInstance;
