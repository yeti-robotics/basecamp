import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

// Local checkouts share the API's team zone. Only the public zone enters the bundle.
function teamTimeZone() {
  if (process.env.BASECAMP_TIME_ZONE) return process.env.BASECAMP_TIME_ZONE.trim();
  for (const file of ['.env.local', '.env']) {
    const path = new URL(`../api/${file}`, import.meta.url);
    if (!existsSync(path)) continue;
    const zone = parseEnv(readFileSync(path, 'utf8')).BASECAMP_TIME_ZONE;
    if (zone) return zone.trim();
  }
  return 'America/New_York';
}

const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.BASECAMP_STANDALONE === 'true' && {
    output: 'standalone',
    outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  }),
  env: { BASECAMP_TIME_ZONE: teamTimeZone() },
  distDir: process.env.BASECAMP_NEXT_DIST_DIR ?? '.next',
  async headers() {
    return [
      { source: '/attendance/display', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      {
        source: '/api/attendance-display/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
    ];
  },
  async rewrites() {
    return [
      '/api/auth/:path*',
      '/api/attendance-display/:path*',
      '/api/attendance/records/:path*',
      '/api/attendance/absence-requests/:path*',
      '/api/attendance/session',
      '/api/attendance/check-in',
      '/api/attendance/check-out',
      '/api/outreach/:path*',
      '/api/events/:path*',
      '/api/eligibility/:path*',
      '/api/seasons/:path*',
      '/api/roster/:path*',
      '/api/access/:path*',
      '/api/settings/attendance/:path*',
      '/api/settings/bot',
      '/api/settings/bot/:path*',
    ].map((source) => ({ source, destination: apiInternalUrl + source }));
  },
};

export default nextConfig;
