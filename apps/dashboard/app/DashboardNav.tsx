'use client';

import {
  CalendarDays,
  CalendarRange,
  ChevronRight,
  ClipboardCheck,
  Clock,
  GalleryVerticalEnd,
  HandHeart,
  LayoutDashboard,
  MonitorCog,
  Search,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Collapsible } from 'radix-ui';
import { type ReactNode, useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import type { SessionUser } from '@/lib/auth';
import type { SeasonView } from '@/lib/seasons';
import { DiscordIcon } from './auth/components/AuthIcons';
import { SignOutButton } from './SignOutButton';

type SeasonAccess = Pick<SeasonView, 'canView' | 'canManage' | 'canManageAttendance'> & {
  canManageTeamSettings: boolean;
};
type Permission = keyof SeasonAccess | 'canViewRoster';

type NavLink = {
  href: string;
  keywords?: string[];
  label: string;
  icon: typeof LayoutDashboard | typeof DiscordIcon;
  permission?: Permission;
};
type NavGroup = {
  label: string;
  icon: typeof LayoutDashboard;
  children: readonly NavLink[];
  permission?: Permission;
};
type NavItem = NavLink | NavGroup;
type NavSection = { label: string; items: readonly NavItem[]; permission?: Permission };

const sections: readonly NavSection[] = [
  {
    label: 'Member',
    items: [
      { href: '/', label: 'Overview', icon: LayoutDashboard },
      { href: '/my-attendance', label: 'My attendance', icon: ClipboardCheck },
      {
        label: 'Team activities',
        icon: CalendarDays,
        children: [
          { href: '/events', label: 'Calendar', keywords: ['events'], icon: CalendarDays },
          { href: '/outreach', label: 'Outreach', icon: HandHeart },
        ],
      },
    ],
  },
  {
    label: 'Team',
    items: [
      {
        href: '/attendance',
        label: 'Attendance',
        icon: ClipboardCheck,
        permission: 'canManageAttendance',
      },
      {
        label: 'Membership',
        icon: Users,
        children: [
          { href: '/roster', label: 'Roster', icon: Users, permission: 'canViewRoster' },
          { href: '/seasons', label: 'Seasons', icon: CalendarRange, permission: 'canView' },
        ],
      },
    ],
  },
  {
    label: 'Reports',
    permission: 'canManageAttendance',
    items: [{ href: '/reports/member-progress', label: 'Member progress', icon: ClipboardCheck }],
  },
  {
    label: 'Administration',
    permission: 'canManage',
    items: [
      {
        href: '/settings/time-zone',
        label: 'Team time zone',
        keywords: ['calendar', 'time zone'],
        icon: Clock,
        permission: 'canManageTeamSettings',
      },
      {
        href: '/settings/admission',
        label: 'Admission settings',
        keywords: ['invitations', 'sign-in', 'Discord'],
        icon: ShieldCheck,
        permission: 'canManageTeamSettings',
      },
      {
        href: '/settings/attendance',
        label: 'Attendance settings',
        keywords: ['display', 'password', 'monitor'],
        icon: MonitorCog,
      },
      {
        href: '/settings/discord',
        label: 'Discord',
        keywords: ['bot', 'sign-in', 'server'],
        icon: DiscordIcon,
      },
    ],
  },
];

const account: NavSection = {
  label: 'Account',
  items: [{ href: '/profile', label: 'Profile', icon: UserRound }],
};

function linksIn(items: readonly NavItem[]) {
  return items.flatMap((item) => ('children' in item ? item.children : [item]));
}

const dashboardLinks = [...sections, account].flatMap(({ items }) => linksIn(items));

function visibleNavigation(seasonAccess: SeasonAccess | null, hasOwnRosterMembership: boolean) {
  const permissions = {
    ...seasonAccess,
    canViewRoster: seasonAccess?.canView || hasOwnRosterMembership,
  };
  const canSee = (permission?: Permission) => !permission || Boolean(permissions[permission]);

  function visibleSection(section: NavSection) {
    const items = canSee(section.permission)
      ? section.items
          .filter((item) => canSee(item.permission))
          .flatMap((item): NavItem[] => {
            if (!('children' in item)) return [item];
            const children = item.children.filter(({ permission }) => canSee(permission));
            return children.length ? [{ ...item, children }] : [];
          })
      : [];
    return { ...section, items };
  }

  const mainSections = sections.map(visibleSection).filter(({ items }) => items.length > 0);
  const accountSection = visibleSection(account);
  return { mainSections, accountSection };
}

function isCurrent(pathname: string, href: string) {
  return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
}

function NavigationLink({
  link,
  pathname,
  nested = false,
}: {
  link: NavLink;
  pathname: string;
  nested?: boolean;
}) {
  const { setOpenMobile } = useSidebar();
  const { href, label, icon: Icon } = link;
  const current = isCurrent(pathname, href);
  const Button = nested ? SidebarMenuSubButton : SidebarMenuButton;

  return (
    <Button asChild isActive={current}>
      <Link
        href={href}
        aria-current={current ? 'page' : undefined}
        title={nested ? undefined : label}
        onNavigate={() => setOpenMobile(false)}
      >
        {!nested && <Icon aria-hidden="true" />}
        <span className={nested ? undefined : 'group-data-[state=collapsed]/sidebar:sr-only'}>
          {label}
        </span>
      </Link>
    </Button>
  );
}

function NavigationSection({
  section,
  pathname,
  closedGroups,
  setGroupOpen,
}: {
  section: NavSection;
  pathname: string;
  closedGroups: ReadonlySet<string>;
  setGroupOpen: (label: string, open: boolean) => void;
}) {
  const { ready, open, setOpen, isMobile } = useSidebar();
  const iconOnly = !isMobile && !open;

  return (
    <SidebarGroup role="group" aria-label={section.label}>
      <SidebarGroupLabel className="group-data-[state=collapsed]/sidebar:hidden">
        {section.label}
      </SidebarGroupLabel>
      <SidebarMenu>
        {section.items.map((item) => {
          if (!('children' in item)) {
            return (
              <SidebarMenuItem key={item.href}>
                <NavigationLink link={item} pathname={pathname} />
              </SidebarMenuItem>
            );
          }

          const expanded = !iconOnly && !closedGroups.has(item.label);
          const hasActiveChild = item.children.some(({ href }) => isCurrent(pathname, href));
          const Icon = item.icon;

          return (
            <Collapsible.Root
              key={item.label}
              open={expanded}
              onOpenChange={(nextOpen) => {
                if (iconOnly) setOpen(true);
                setGroupOpen(item.label, nextOpen);
              }}
              asChild
            >
              <SidebarMenuItem>
                <Collapsible.Trigger asChild>
                  <SidebarMenuButton
                    disabled={!ready}
                    isActive={!expanded && hasActiveChild}
                    title={item.label}
                    className="group/submenu"
                  >
                    <Icon aria-hidden="true" />
                    <span className="group-data-[state=collapsed]/sidebar:sr-only">
                      {item.label}
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="ml-auto motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out group-data-[state=open]/submenu:rotate-90 group-data-[state=collapsed]/sidebar:hidden"
                    />
                  </SidebarMenuButton>
                </Collapsible.Trigger>
                <Collapsible.Content>
                  <SidebarMenuSub>
                    {item.children.map((child) => (
                      <li key={child.href}>
                        <NavigationLink link={child} pathname={pathname} nested />
                      </li>
                    ))}
                  </SidebarMenuSub>
                </Collapsible.Content>
              </SidebarMenuItem>
            </Collapsible.Root>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}

export function DashboardNav({
  user,
  seasonAccess,
  hasOwnRosterMembership,
  impersonationBanner,
  children,
}: {
  user?: SessionUser;
  seasonAccess: SeasonAccess | null;
  hasOwnRosterMembership: boolean;
  impersonationBanner?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();

  if (
    !user ||
    !pathname ||
    isCurrent(pathname, '/attendance/display') ||
    !dashboardLinks.some(({ href }) => isCurrent(pathname, href))
  ) {
    return (
      <>
        {impersonationBanner}
        {children}
      </>
    );
  }

  return (
    <SidebarProvider className="relative" data-slot="dashboard-shell">
      <DashboardShell
        user={user}
        pathname={pathname}
        seasonAccess={seasonAccess}
        hasOwnRosterMembership={hasOwnRosterMembership}
        impersonationBanner={impersonationBanner}
      >
        {children}
      </DashboardShell>
    </SidebarProvider>
  );
}

function DashboardShell({
  user,
  pathname,
  seasonAccess,
  hasOwnRosterMembership,
  impersonationBanner,
  children,
}: {
  user: SessionUser;
  pathname: string;
  seasonAccess: SeasonAccess | null;
  hasOwnRosterMembership: boolean;
  impersonationBanner?: ReactNode;
  children: ReactNode;
}) {
  const { open, isMobile, setOpenMobile } = useSidebar();
  const [closedGroups, setClosedGroups] = useState(() => new Set<string>());
  const [searchDraft, setSearchDraft] = useState<{ pathname: string; value: string }>();

  // Clear the draft without remounting the sidebar or resetting its groups.
  if (searchDraft && (searchDraft.pathname !== pathname || (!open && !isMobile))) {
    setSearchDraft(undefined);
  }
  const search = searchDraft?.value ?? '';

  // biome-ignore lint/correctness/useExhaustiveDependencies: Dismiss the mobile drawer on route changes.
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, setOpenMobile]);

  const { mainSections, accountSection } = visibleNavigation(seasonAccess, hasOwnRosterMembership);
  const visibleSections = [...mainSections, accountSection];
  const query = search.trim().toLowerCase();
  const results = query
    ? visibleSections
        .flatMap(({ items }) => linksIn(items))
        .filter(({ label, keywords = [] }) =>
          [label, ...keywords].some((term) => term.toLowerCase().includes(query)),
        )
    : [];

  function setGroupOpen(label: string, expanded: boolean) {
    setClosedGroups((closed) => {
      const next = new Set(closed);
      if (expanded) next.delete(label);
      else next.add(label);
      return next;
    });
  }

  return (
    <>
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:absolute focus:top-2 focus:left-28"
      >
        Skip to content
      </a>
      <Sidebar>
        <SidebarHeader>
          <Link
            href="/"
            aria-label="Basecamp home"
            title="Basecamp"
            onNavigate={() => setOpenMobile(false)}
            className="mr-12 flex h-12 items-center gap-2.5 rounded-md px-2 hover:bg-sidebar-accent md:mr-0 group-data-[state=collapsed]/sidebar:h-8 group-data-[state=collapsed]/sidebar:justify-center group-data-[state=collapsed]/sidebar:px-0"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
              <GalleryVerticalEnd aria-hidden="true" className="size-4" />
            </span>
            <span className="flex min-w-0 flex-col gap-1 leading-none group-data-[state=collapsed]/sidebar:hidden">
              <span className="text-sm font-medium">Basecamp</span>
              <span className="truncate text-xs text-muted-foreground">YETI Robotics</span>
            </span>
          </Link>
          <div className="relative group-data-[state=collapsed]/sidebar:hidden">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label="Find a page"
              placeholder="Find a page"
              value={search}
              onChange={(event) => setSearchDraft({ pathname, value: event.target.value })}
              className="h-10 pl-8 md:h-8"
            />
          </div>
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label="Dashboard">
            {query ? (
              <SidebarGroup>
                {results.length ? (
                  <SidebarMenu>
                    {results.map((link) => (
                      <SidebarMenuItem key={link.href}>
                        <NavigationLink link={link} pathname={pathname} />
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                ) : (
                  <p role="status" className="px-2 py-3 text-sm text-muted-foreground">
                    No matching pages
                  </p>
                )}
              </SidebarGroup>
            ) : (
              mainSections.map((section) => (
                <NavigationSection
                  key={section.label}
                  section={section}
                  pathname={pathname}
                  closedGroups={closedGroups}
                  setGroupOpen={setGroupOpen}
                />
              ))
            )}
          </nav>
        </SidebarContent>
        {!query && accountSection.items.length > 0 && (
          <SidebarFooter className="border-t border-sidebar-border p-0">
            <nav aria-label="Account">
              <NavigationSection
                section={accountSection}
                pathname={pathname}
                closedGroups={closedGroups}
                setGroupOpen={setGroupOpen}
              />
            </nav>
            <div className="flex flex-col gap-2 px-2 pb-2">
              <p className="truncate px-2 text-xs text-muted-foreground group-data-[state=collapsed]/sidebar:hidden">
                {user.name || 'Team member'}
              </p>
              <SignOutButton
                iconOnly={!open && !isMobile}
                className="mt-0 [&>button]:h-11 md:[&>button]:h-8"
              />
            </div>
          </SidebarFooter>
        )}
      </Sidebar>
      <div className="min-w-0 flex-1">
        <div className="sticky top-0 z-30 bg-background pt-[env(safe-area-inset-top)]">
          {impersonationBanner}
          <header className="flex h-14 items-center gap-2 border-b bg-background px-3 md:px-4">
            <SidebarTrigger className="size-11 shrink-0 md:size-8" />
            <span aria-hidden="true" className="mr-1 h-4 w-px bg-border" />
            <PageBreadcrumb sections={visibleSections} pathname={pathname} />
          </header>
        </div>
        {children}
      </div>
    </>
  );
}

function PageBreadcrumb({ sections, pathname }: { sections: NavSection[]; pathname: string }) {
  const currentSection = sections.find(({ items }) =>
    linksIn(items).some(({ href }) => isCurrent(pathname, href)),
  );
  const currentPage =
    currentSection && linksIn(currentSection.items).find(({ href }) => isCurrent(pathname, href));
  const currentGroup = currentSection?.items.find(
    (item) => 'children' in item && item.children.some(({ href }) => isCurrent(pathname, href)),
  );

  return currentPage && currentSection ? (
    <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm">
      <span className="hidden text-muted-foreground sm:inline">
        {currentGroup?.label ?? currentSection.label}
      </span>
      <ChevronRight aria-hidden="true" className="hidden size-3 text-muted-foreground sm:block" />
      <span aria-current="page">{currentPage.label}</span>
    </nav>
  ) : (
    <span className="text-sm font-medium">Basecamp</span>
  );
}
