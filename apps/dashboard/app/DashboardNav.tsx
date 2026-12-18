'use client';

import { Command } from 'cmdk';
import {
  CalendarDays,
  CalendarRange,
  ChevronRight,
  ClipboardCheck,
  Clock,
  HandHeart,
  LayoutDashboard,
  MonitorCog,
  Palette,
  Plug,
  Search,
  Sheet,
  ShieldCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Collapsible, Dialog } from 'radix-ui';
import { type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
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
import { ModeSwitch, TeamBrand } from './TeamBrand';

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
        href: '/settings/branding',
        label: 'Branding',
        icon: Palette,
        keywords: ['team branding', 'logo', 'favicon', 'colors', 'theme', 'appearance'],
        permission: 'canManageTeamSettings',
      },
      {
        href: '/settings/time-zone',
        label: 'Time zone',
        keywords: ['calendar', 'team time zone'],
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
        label: 'Integrations',
        icon: Plug,
        children: [
          {
            href: '/settings/discord',
            label: 'Discord',
            keywords: ['bot', 'sign-in', 'server', 'integrations'],
            icon: DiscordIcon,
          },
          {
            href: '/settings/google',
            label: 'Google',
            keywords: ['sheets', 'attendance export', 'integrations'],
            icon: Sheet,
            permission: 'canManageTeamSettings',
          },
          {
            href: '/settings/integrations',
            label: 'Service tokens',
            keywords: ['api', 'outreach sync', 'integrations'],
            icon: Plug,
            permission: 'canManageTeamSettings',
          },
        ],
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: Dismiss the mobile drawer on route changes.
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, setOpenMobile]);

  const { mainSections, accountSection } = visibleNavigation(seasonAccess, hasOwnRosterMembership);
  const visibleSections = [...mainSections, accountSection];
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
            <TeamBrand />
          </Link>
          {!isMobile && <PageSearch key={pathname} sections={visibleSections} />}
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label="Dashboard">
            {mainSections.map((section) => (
              <NavigationSection
                key={section.label}
                section={section}
                pathname={pathname}
                closedGroups={closedGroups}
                setGroupOpen={setGroupOpen}
              />
            ))}
          </nav>
        </SidebarContent>
        {accountSection.items.length > 0 && (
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
            <div className="ml-auto flex items-center gap-2">
              <ModeSwitch />
              {isMobile && <PageSearch key={pathname} sections={visibleSections} />}
            </div>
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

function PageSearch({ sections }: { sections: NavSection[] }) {
  const router = useRouter();
  const { isMobile, open: sidebarOpen } = useSidebar();
  const [open, setOpen] = useState(false);
  const [shortcut, setShortcut] = useState('Ctrl K');
  const iconOnly = isMobile || !sidebarOpen;

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('⌘ K');

    function handleShortcut(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== 'k' ||
        event.altKey ||
        event.shiftKey ||
        event.defaultPrevented ||
        event.isComposing
      )
        return;
      if (!open && document.querySelector('[role="dialog"][data-state="open"]')) return;
      event.preventDefault();
      if (!event.repeat) setOpen((current) => !current);
    }

    document.addEventListener('keydown', handleShortcut);
    return () => document.removeEventListener('keydown', handleShortcut);
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button
          type="button"
          aria-label="Find a page"
          aria-keyshortcuts="Meta+K Control+K"
          title="Find a page"
          variant={iconOnly ? 'ghost' : 'outline'}
          size={iconOnly ? 'icon' : 'default'}
          className={isMobile ? 'ml-auto size-11' : 'w-full gap-2 text-muted-foreground'}
        >
          <Search aria-hidden="true" />
          {!iconOnly && (
            <>
              Find a page
              <kbd className="ml-auto rounded border px-1.5 font-sans text-xs">{shortcut}</kbd>
            </>
          )}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 supports-backdrop-filter:backdrop-blur-xs" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-xl md:top-[15dvh]"
        >
          <Dialog.Title className="sr-only">Find a page</Dialog.Title>
          <Command label="Find a page" loop>
            <div className="flex items-center gap-3 border-b pr-1 pl-4">
              <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <Command.Input
                placeholder="Find a page"
                className="h-13 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
              />
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" className="size-11" aria-label="Close search">
                  <X aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
            <Command.List className="max-h-[min(45dvh,24rem)] overflow-y-auto overscroll-contain p-1.5 md:max-h-[min(65dvh,24rem)]">
              <Command.Empty className="py-6 text-center text-sm text-muted-foreground">
                No matching pages
              </Command.Empty>
              {sections.map(({ label, items }) => (
                <Command.Group
                  key={label}
                  heading={label}
                  className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  {linksIn(items).map(({ href, label, icon: Icon, keywords }) => (
                    <Command.Item
                      key={href}
                      value={label}
                      keywords={keywords}
                      onSelect={() => {
                        setOpen(false);
                        router.push(href);
                      }}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 text-sm aria-selected:bg-brand/15 aria-selected:text-brand md:min-h-9"
                    >
                      <Icon aria-hidden="true" className="size-4" />
                      {label}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
