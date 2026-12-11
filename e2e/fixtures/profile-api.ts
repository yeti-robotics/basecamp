import { createServer } from 'node:http';

const user = { id: 'member', name: 'Discord Member', email: 'member@example.test' };
let preferredName: string | null = null;

createServer(async (request, response) => {
  function json(status: number, body: unknown) {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  }

  if (request.url === '/health') return json(200, 'ok');
  const hasSession = request.headers.cookie === 'better-auth.session_token=member';
  if (request.url === '/api/auth/get-session') {
    return json(200, hasSession ? { user, session: { id: 'test-session' } } : null);
  }
  if (!hasSession) return json(401, null);

  switch (request.url) {
    case '/api/roster/profile': {
      if (request.method === 'PATCH') {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk);
        const input: unknown = JSON.parse(Buffer.concat(chunks).toString());
        const name =
          input &&
          typeof input === 'object' &&
          'preferredName' in input &&
          typeof input.preferredName === 'string'
            ? input.preferredName.trim().replace(/\s+/g, ' ')
            : '';
        if (!name || name.length > 80) {
          return json(400, { message: 'Enter a name between 1 and 80 characters' });
        }
        preferredName = name;
      }
      return json(200, { name: user.name, preferredName });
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
