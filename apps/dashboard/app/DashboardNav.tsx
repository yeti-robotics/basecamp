'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Brand } from '@/components/Brand';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import type { SessionUser } from '@/lib/auth';
import type { SeasonView } from '@/lib/seasons';
import { cn } from '@/lib/utils';
import { SignOutButton } from './SignOutButton';

const links = [
  { href: '/', label: 'Overview' },
  { href: '/events', label: 'Events' },
  { href: '/outreach', label: 'Outreach' },
  { href: '/procurement', label: 'Procurement' },
  { href: '/attendance', label: 'Attendance', permission: 'canManageAttendance' },
  { href: '/seasons', label: 'Seasons', permission: 'canView' },
  { href: '/roster', label: 'Roster', permission: 'canViewRoster' },
  { href: '/settings/bot', label: 'Settings', permission: 'canManage' },
] as const;

type SeasonAccess = Pick<SeasonView, 'canView' | 'canManage' | 'canManageAttendance'>;

export function DashboardNav({
  user,
  seasonAccess,
  hasOwnRosterMembership,
}: {
  user?: SessionUser;
  seasonAccess: SeasonAccess | null;
  hasOwnRosterMembership: boolean;
}) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);

  // On narrow screens the links scroll sideways; keep the current page's link in view.
  useEffect(() => {
    if (!pathname) return;
    navRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [pathname]);

  if (
    !pathname ||
    pathname === '/attendance/display' ||
    (pathname !== '/profile' &&
      !links.some(
        ({ href }) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`)),
      ))
  ) {
    return null;
  }

  const initials =
    user?.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((name) => name[0])
      .join('') || 'TM';

  const permissions = {
    ...seasonAccess,
    canViewRoster: seasonAccess?.canView || hasOwnRosterMembership,
  };
  const visibleLinks = links.filter(
    (link) => !('permission' in link) || permissions[link.permission],
  );

  return (
    <header data-slot="dashboard-nav" className="sticky top-0 z-40 border-b bg-card">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-lg bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <div className="flex items-center gap-3">
          <Brand />
          <span className="hidden text-sm text-muted-foreground sm:inline">YETI Robotics</span>
        </div>
        {user && (
          <div className="flex min-w-0 items-center gap-3">
            <Avatar className="hidden border sm:flex">
              <AvatarFallback className="font-mono text-xs">{initials}</AvatarFallback>
            </Avatar>
            <div className="hidden min-w-0 sm:block">
              <p className="max-w-40 truncate text-xs font-medium">{user.name || 'Team member'}</p>
              <p className="mt-0.5 max-w-48 truncate text-[11px] text-muted-foreground">
                {user.email}
              </p>
            </div>
            <SignOutButton className="mt-0 shrink-0" />
          </div>
        )}
      </div>
      <nav
        ref={navRef}
        aria-label="Dashboard"
        className="mx-auto flex max-w-7xl gap-x-4 overflow-x-auto px-5 text-sm [scrollbar-width:none] sm:gap-x-6 sm:px-8 [&::-webkit-scrollbar]:hidden"
      >
        {visibleLinks.map(({ href, label }) => {
          const current = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'shrink-0 border-b-2 border-transparent py-2.5 font-medium transition-colors',
                !current && 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
