import { getSessionCookie } from 'better-auth/cookies';
import { type NextRequest, NextResponse } from 'next/server';

export function proxy(request: NextRequest) {
  // Pages and the API still validate the session for requests that carry a cookie.
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL('/auth', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/events/:path*',
    '/outreach',
    '/attendance',
    '/seasons',
    '/roster',
    '/settings/bot',
    '/profile',
  ],
};
