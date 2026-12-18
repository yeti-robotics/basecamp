import { fileURLToPath } from 'node:url';

const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.BASECAMP_STANDALONE === 'true' && {
    output: 'standalone',
    outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  }),
  poweredByHeader: false,
  distDir: process.env.BASECAMP_NEXT_DIST_DIR ?? '.next',
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
          },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]
            : []),
        ],
      },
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
      '/api/integrations/google/:path*',
      '/api/integrations/tokens/:path*',
      '/api/settings/attendance/:path*',
      '/api/settings/bot',
      '/api/settings/bot/:path*',
    ].map((source) => ({ source, destination: apiInternalUrl + source }));
  },
};

export default nextConfig;
