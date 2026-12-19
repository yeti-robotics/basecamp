import { getSessionCookie } from 'better-auth/cookies';
import { type NextRequest, NextResponse } from 'next/server';

export function proxy(request: NextRequest) {
  // Pages and the API still validate the session for requests that carry a cookie.
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL('/auth', request.url));
  }

  // Consume the greeting on the first dashboard document, never on a prefetch.
  if (
    request.nextUrl.pathname === '/' &&
    request.headers.get('sec-fetch-dest') === 'document' &&
    request.cookies.get('basecamp-welcome')?.value === '1'
  ) {
    request.cookies.delete('basecamp-welcome');
    const headers = new Headers(request.headers);
    headers.set('x-basecamp-welcome', '1');
    const response = NextResponse.next({ request: { headers } });
    response.cookies.delete('basecamp-welcome');
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/events/:path*',
    '/outreach',
    '/attendance',
    '/my-attendance',
    '/reports/member-progress',
    '/seasons',
    '/roster',
    '/settings/admission',
    '/settings/time-zone',
    '/settings/branding',
    '/settings/bot',
    '/settings/discord',
    '/profile',
    '/onboarding',
  ],
};
