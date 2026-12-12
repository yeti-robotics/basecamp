import { createServer } from 'node:http';

const user = { id: 'member', name: 'Discord Member', email: 'member@example.test' };
let profile = {};

createServer(async (request, response) => {
  function json(status: number, body: unknown) {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  }

  if (request.url === '/health') return json(200, 'ok');
  const hasSession = request.headers.cookie
    ?.split(/;\s*/)
    .includes('better-auth.session_token=member');
  if (request.url === '/api/auth/get-session') {
    return json(200, hasSession ? { user, session: { id: 'test-session' } } : null);
  }
  if (!hasSession) return json(401, null);

  switch (request.url) {
    case '/api/roster/profile': {
      if (request.method === 'PATCH') {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk);
        const { firstName, lastName } = JSON.parse(Buffer.concat(chunks).toString());
        if (!firstName?.trim() || !lastName?.trim()) {
          return json(400, { message: 'Enter both your first and last name.' });
        }
        profile = { firstName, lastName, preferredName: `${firstName} ${lastName}` };
      }
      return json(200, { name: user.name, ...profile });
    }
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
