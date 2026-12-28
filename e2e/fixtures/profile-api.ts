import { createServer } from 'node:http';
import { discordServers } from './discord-servers.js';

const user = { id: 'member', name: 'Discord Member', email: 'member@example.test' };
let profile = {};
const timings = new Map<string, { path: string; ms: number; finishedAt: number }[]>();
const streamingData: Record<string, unknown> = {
  '/api/auth/get-session': { user, session: { id: 'stream-test' } },
  '/api/roster/profile': {
    ...user,
    firstName: 'Discord',
    lastName: 'Member',
    preferredName: user.name,
  },
  '/api/roster/me': null,
  '/api/roster/current': { members: [], seasons: [], canManage: true, season: null },
  '/api/events': [],
  '/api/access/admission': { policy: 'guild', guildId: discordServers.original, invitations: [] },
  '/api/access/admission/oauth': {
    clientId: '100000000000000011',
    pendingClientId: null,
    loadedClientId: '100000000000000011',
    pendingLoaded: false,
    activeLoaded: true,
  },
  '/api/settings/bot': {
    desiredEnabled: false,
    tokenConfigured: false,
    connection: 'off',
    statusMessage: 'Ready',
  },
  '/api/integrations/google': {
    email: null,
    spreadsheetUrl: null,
    enabled: false,
    lastSuccessAt: null,
    recordCount: null,
    error: null,
    syncing: false,
    seasons: [],
  },
  '/api/attendance/records/present': { at: new Date().toISOString(), members: [] },
  '/api/attendance/records': { records: [], truncated: false },
  '/api/attendance/overview': {
    season: { id: 1, name: 'Test season' },
    hours: { meeting: 0, outreach: 0, total: 0 },
    requirements: null,
    recentActivity: [],
  },
  '/api/attendance/session': { checkedInAt: null },
  '/api/attendance/records/mine': { records: [], hasMore: false },
  '/api/attendance/absence-requests': { canRequest: true, meetings: [], requests: [] },
  '/api/attendance/member-progress': [],
  '/api/attendance/absence-requests/pending': [],
  '/api/outreach': {
    seasonId: 1,
    canManage: true,
    canRegister: true,
    opportunities: [],
    supervisors: [],
    swaps: [],
  },
  '/api/outreach/programs': {
    programs: [],
    students: [],
    memberships: [],
    season: null,
    marks: [],
  },
};
const recoveredSessions = new Set<string>();
const zoneEvent = {
  id: 91,
  seasonId: 1,
  seasonName: 'Test season',
  name: 'Timezone outreach',
  description: null,
  location: 'Library',
  startsAt: '2030-12-06T06:30:00Z',
  endsAt: '2030-12-06T07:00:00Z',
  timeZone: null,
  eventType: 'outreach',
  hourCategory: 'outreach',
  status: 'scheduled',
  managedOutreach: true,
};

createServer(async (request, response) => {
  function json(status: number, body: unknown) {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  }

  if (request.url === '/health') return json(200, 'ok');
  const cookies = request.headers.cookie?.split(/;\s*/) ?? [];
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (path === '/api/access/branding') return json(200, { branding: null });
  if (path === '/api/access/time-zone')
    return json(200, {
      timeZone: cookies.includes('zone-test=true') ? 'America/Los_Angeles' : 'America/New_York',
    });
  const run = cookies.find((cookie) => cookie.startsWith('stream-run='));
  if (run && cookies.includes('better-auth.session_token=stream')) {
    const log = timings.get(run) ?? [];
    if (path === '/timings') {
      timings.delete(run);
      return json(200, log);
    }
    timings.set(run, log);
    if (cookies.includes('zone-test=true')) {
      if (path === '/api/events') return json(200, [zoneEvent]);
      if (path === '/api/outreach')
        return json(200, {
          seasonId: 1,
          canManage: true,
          canRegister: false,
          swaps: [],
          supervisors: [],
          opportunities: [
            {
              ...zoneEvent,
              capacity: 3,
              registeredCount: 0,
              registeredAt: null,
              withdrawnAt: null,
              creditedHours: 0,
              supervisor: null,
              supervisorUserId: null,
              registrationClosesAt: '2030-12-06T05:30:00Z',
            },
          ],
        });
    }
    const start = performance.now();
    if (cookies.includes(`slow=${encodeURIComponent(path)}`)) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
    log.push({ path, finishedAt: Date.now(), ms: Math.round(performance.now() - start) });
    if (
      path === '/api/seasons' &&
      cookies.includes('discord-admin=true') &&
      !cookies.includes('denied=true')
    ) {
      return json(200, {
        canView: true,
        canManage: true,
        canManageAttendance: true,
        canBootstrap: false,
        seasons: [],
        currentSeasonId: null,
      });
    }
    if (cookies.includes('attendance-reader=true')) {
      if (path === '/api/attendance/records') return json(403, null);
      if (path === '/api/attendance/records/current-meeting')
        return json(200, {
          activeMeeting: true,
          members: [{ name: 'Test Member', signedIn: true }],
        });
    }
    if (cookies.includes('denied=true')) {
      if (
        path === '/api/attendance/member-progress' ||
        path === '/api/attendance/records' ||
        path === '/api/attendance/records/current-meeting'
      )
        return json(403, null);
      if (path === '/api/outreach')
        return json(200, {
          opportunities: [],
          supervisors: [],
          swaps: [],
          canManage: false,
          canRegister: false,
          seasonId: null,
        });
    }
    if (path === '/api/attendance/overview' && cookies.includes('malformed-overview=true')) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      return response.end('{');
    }
    const seasonId = new URL(request.url ?? '/', 'http://localhost').searchParams.get('seasonId');
    if (path === '/api/roster/view' && seasonId === '99') return json(404, null);
    if (path === '/api/roster/view' && seasonId === '1') {
      if (log.filter((entry) => entry.path === path).length === 1) return json(503, null);
      return json(200, {
        season: {
          id: 1,
          name: '2024–25',
          startsOn: '2024-05-15',
          endsOn: '2025-05-14',
          readOnly: true,
        },
        members: [],
        canManage: true,
        seasons: [],
        selectedSeasonId: 1,
      });
    }
    if (path === '/api/auth/get-session' && cookies.includes('impersonating=true')) {
      return json(200, { user, session: { id: 'stream-test', impersonatedBy: 'staff' } });
    }
    if (path in streamingData) return json(200, streamingData[path]);
    return json(403, null);
  }
  const recoveringSession = cookies.find((cookie) =>
    cookie.startsWith('better-auth.session_token=member-after-restart-'),
  );
  const renewalDue = cookies.includes('better-auth.session_token=renewal-due');
  const hasSession =
    renewalDue || recoveringSession || cookies.includes('better-auth.session_token=member');
  if (request.url === '/api/auth/get-session') {
    if (renewalDue) {
      if (request.method === 'POST') {
        response.setHeader(
          'Set-Cookie',
          'better-auth.session_token=member; Path=/; Max-Age=604800; HttpOnly; SameSite=Lax',
        );
      }
      return json(200, {
        user,
        session: { id: 'renewal-test' },
        needsRefresh: request.method === 'GET',
      });
    }
    if (recoveringSession && !recoveredSessions.has(recoveringSession)) {
      recoveredSessions.add(recoveringSession);
      return json(503, { message: 'Starting up' });
    }
    return json(200, hasSession ? { user, session: { id: 'test-session' } } : null);
  }
  if (!hasSession) return json(401, null);

  switch (request.url) {
    case '/api/roster/profile': {
      if (recoveringSession) {
        return json(200, {
          name: user.name,
          firstName: 'Discord',
          lastName: 'Member',
          preferredName: user.name,
        });
      }
      if (request.method === 'PATCH') {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk);
        const { firstName, lastName } = JSON.parse(Buffer.concat(chunks).toString());
        if (!firstName?.trim() || !lastName?.trim()) {
          return json(400, { message: 'Enter both your first and last name.' });
        }
        if (request.headers['x-basecamp-onboarding'] === '1')
          response.setHeader(
            'Set-Cookie',
            'basecamp-welcome=1; Path=/; Max-Age=60; HttpOnly; SameSite=Lax',
          );
        profile = { firstName, lastName, preferredName: `${firstName} ${lastName}` };
      }
      return json(200, { name: user.name, ...profile });
    }
    case '/api/events':
      if (recoveringSession) return json(200, []);
      return json(403, null);
    case '/api/roster/me':
      return json(200, null);
    case '/api/attendance/overview':
      return json(200, {
        season: null,
        hours: { meeting: 0, outreach: 0, total: 0 },
        requirements: null,
        recentActivity: [],
      });
    default:
      return json(403, null);
  }
}).listen(43173, '127.0.0.1');
