'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Brand } from '@/components/Brand';
import { cn } from '@/lib/utils';
import { SignOutButton } from './SignOutButton';

const links = [
  { href: '/', label: 'Overview' },
  { href: '/events', label: 'Events' },
  { href: '/attendance', label: 'Attendance' },
  { href: '/seasons', label: 'Seasons' },
  { href: '/roster', label: 'Roster' },
  { href: '/settings/bot', label: 'Settings' },
];

export function DashboardNav() {
  const pathname = usePathname();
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
        <SignOutButton className="mt-0" />
      </div>
      <nav
        aria-label="Dashboard"
        className="mx-auto flex max-w-7xl flex-wrap gap-x-4 px-5 text-sm sm:gap-x-6 sm:px-8"
      >
        {links.map(({ href, label }) => {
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
