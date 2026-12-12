const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';

/** @type {import('next').NextConfig} */
const nextConfig = {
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
      {
        source: '/api/auth/:path*',
        destination: `${apiInternalUrl}/api/auth/:path*`,
      },
      {
        source: '/api/attendance-display/:path*',
        destination: `${apiInternalUrl}/api/attendance-display/:path*`,
      },
      {
        source: '/api/attendance/records/:path*',
        destination: `${apiInternalUrl}/api/attendance/records/:path*`,
      },
      {
        source: '/api/attendance/absence-requests/:path*',
        destination: `${apiInternalUrl}/api/attendance/absence-requests/:path*`,
      },
      {
        source: '/api/attendance/session',
        destination: `${apiInternalUrl}/api/attendance/session`,
      },
      {
        source: '/api/attendance/check-in',
        destination: `${apiInternalUrl}/api/attendance/check-in`,
      },
      {
        source: '/api/attendance/check-out',
        destination: `${apiInternalUrl}/api/attendance/check-out`,
      },
      {
        source: '/api/outreach/:path*',
        destination: `${apiInternalUrl}/api/outreach/:path*`,
      },
      {
        source: '/api/events/:path*',
        destination: `${apiInternalUrl}/api/events/:path*`,
      },
      {
        source: '/api/eligibility/:path*',
        destination: `${apiInternalUrl}/api/eligibility/:path*`,
      },
      {
        source: '/api/seasons/:path*',
        destination: `${apiInternalUrl}/api/seasons/:path*`,
      },
      {
        source: '/api/roster/:path*',
        destination: `${apiInternalUrl}/api/roster/:path*`,
      },
      {
        source: '/api/access/:path*',
        destination: `${apiInternalUrl}/api/access/:path*`,
      },
      {
        source: '/api/settings/attendance/:path*',
        destination: `${apiInternalUrl}/api/settings/attendance/:path*`,
      },
      {
        source: '/api/settings/bot',
        destination: `${apiInternalUrl}/api/settings/bot`,
      },
      {
        source: '/api/settings/bot/:path*',
        destination: `${apiInternalUrl}/api/settings/bot/:path*`,
      },
    ];
  },
};

export default nextConfig;
