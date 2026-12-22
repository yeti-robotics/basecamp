// Only the browser suite launches this loopback server. The normal app owns OAuth,
// its signing key, session creation hooks, storage, authorization and HTTP routes.
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request as ExpressRequest, Response as ExpressResponse, NextFunction } from 'express';
import { discordServers } from './discord-servers.js';
import { googleFetch, publishedSheets } from './google-sheets.js';

if (
  !/^postgresql:\/\/e2e:[a-f0-9]{64}@127\.0\.0\.1:\d+\/basecamp_e2e_[a-f0-9]{16}$/.test(
    process.env.DATABASE_URL ?? '',
  )
) {
  throw new Error('Start the browser suite with pnpm test:e2e.');
}

const botStudent = {
  id: '100000000000000088',
  username: 'Bot Student',
  email: 'bot@example.invalid',
};
const profiles = new Map([
  ['bot-student', botStudent],
  [
    'progress-leader',
    {
      id: '100000000000000017',
      username: 'Progress Leader',
      email: 'progress-leader@example.invalid',
    },
  ],
  [
    'credit-student',
    { id: '100000000000000006', username: 'Credit Student', email: 'credit@example.invalid' },
  ],
  [
    'mentor',
    { id: '100000000000000002', username: 'Fixture Mentor', email: 'mentor@example.invalid' },
  ],
  [
    'mobile-student',
    { id: '100000000000000004', username: 'Mobile Student', email: 'mobile@example.invalid' },
  ],
  [
    'admin',
    { id: '100000000000000005', username: 'Fixture Admin', email: 'admin@example.invalid' },
  ],
  [
    'outsider',
    { id: '100000000000000018', username: 'Invited Outsider', email: 'outsider@example.invalid' },
  ],
  [
    'uninvited',
    { id: '100000000000000019', username: 'Uninvited Member', email: 'uninvited@example.invalid' },
  ],
  [
    'second-server-student',
    {
      id: '100000000000000021',
      username: 'Second Server Student',
      email: 'second@example.invalid',
    },
  ],
  [
    'new-student',
    { id: '100000000000000003', username: 'New Student', email: 'new-student@example.invalid' },
  ],
  [
    'rollover-student',
    { id: '100000000000000007', username: 'Rollover Student', email: 'rollover@example.invalid' },
  ],
]);

// Same identity before and after leaving the server.
const formerAdmin = {
  id: '100000000000000020',
  username: 'Former Member',
  email: 'former@example.invalid',
};
profiles.set('member', formerAdmin);
profiles.set('departed', formerAdmin);

let outsiderGuildChecks = 0;
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (
    url.origin === 'https://oauth2.googleapis.com' ||
    url.origin === 'https://sheets.googleapis.com'
  ) {
    return googleFetch(req, url);
  }
  if (url.origin !== 'https://discord.com') throw new Error(`Unexpected fetch to ${url.origin}`);
  if (url.pathname === '/api/oauth2/token' && req.method === 'POST') {
    const body = new URLSearchParams(await req.text());
    const code = body.get('code');
    const validClient =
      (body.get('client_id') === '100000000000000010' &&
        body.get('client_secret') === 'test-client-secret') ||
      (body.get('client_id') === '100000000000000011' &&
        body.get('client_secret') === 'synthetic-new-client-secret');
    if (!validClient) return Response.json({ error: 'invalid_client' }, { status: 401 });
    if (code && profiles.has(code)) {
      return Response.json({
        access_token: code,
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'identify email guilds.members.read',
      });
    }
  }
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  const profile = token ? profiles.get(token) : undefined;
  if (profile && url.pathname === '/api/users/@me') {
    return Response.json({ ...profile, verified: true, avatar: null, discriminator: '0' });
  }
  const guildId = /^\/api\/v10\/users\/@me\/guilds\/(\d+)\/member$/.exec(url.pathname)?.[1];
  if (profile && guildId === discordServers.inaccessible)
    return new Response(null, { status: 404 });
  if (profile && guildId === discordServers.second) {
    return token === 'admin' || token === 'second-server-student'
      ? Response.json({ user: { id: profile.id } })
      : new Response(null, { status: 404 });
  }
  if (profile && guildId === discordServers.original) {
    if (token === 'departed' || token === 'second-server-student')
      return new Response(null, { status: 404 });
    if (token === 'outsider') {
      outsiderGuildChecks++;
      return new Response(null, { status: 404 });
    }
    return Response.json({ user: { id: profile.id } });
  }
  throw new Error(`Unexpected Discord request: ${req.method} ${url.pathname}`);
};

// Load the application after installing the provider fixture so even clients which
// capture fetch at import time cannot contact either provider.
const { AppModule } = await import('../../apps/api/dist/src/app.module.js');
const { dashboardSecurity } = await import('../../apps/api/dist/src/configure-http.js');
const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
// This fixture listens only on loopback. Simulate separate display clients behind the dashboard proxy.
app.set('trust proxy', 'loopback');
app.use(dashboardSecurity(process.env.BETTER_AUTH_URL!));
const { AttendanceService } = await import(
  '../../apps/api/dist/src/attendance/attendance.service.js'
);
app.use('/e2e/bot-signin', async (req: ExpressRequest, res: ExpressResponse) => {
  const result = await app.get(AttendanceService).signInWithCode(
    {
      discordId: req.query.invited === 'true' ? '100000000000000089' : botStudent.id,
      name: botStudent.username,
      guildId: String(req.query.guild),
    },
    String(req.query.code),
  );
  res.json(result.isOk() ? result.value : { error: result.error.message });
});
app.use('/e2e/outsider-guild-checks', (_req: ExpressRequest, res: ExpressResponse) => {
  res.json(outsiderGuildChecks);
});
app.use('/e2e/google-sheets', (_req: ExpressRequest, res: ExpressResponse) => {
  res.json(publishedSheets());
});
app.use(
  '/api/attendance/overview',
  (req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
    // The dashboard fetches the overview server-side and forwards the browser's cookies.
    if (req.headers.cookie?.split(/;\s*/).includes('e2e-fail-attendance-overview=1')) {
      return res.sendStatus(503);
    }
    next();
  },
);
app.enableShutdownHooks();
// The rotation test starts a fresh process against the same isolated database.
await app.listen(process.send ? 0 : 43171, '127.0.0.1');
process.send?.(await app.getUrl());
