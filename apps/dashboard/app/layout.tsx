import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Toaster } from '@/components/ui/sonner';
import { getSession } from '@/lib/auth';
import { getDashboardAccess } from '@/lib/dashboard-access';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { TeamTimeZoneContext } from '@/lib/use-team-time-zone';
import { DashboardNav } from './DashboardNav';
import { DashboardQueries } from './DashboardQueries';
import { ImpersonationBanner } from './ImpersonationBanner';
import { SessionRenewal } from './SessionRenewal';
import './globals.css';

const geistSans = localFont({
  src: './fonts/GeistVF.woff',
  variable: '--font-geist-sans',
});
const geistMono = localFont({
  src: './fonts/GeistMonoVF.woff',
  variable: '--font-geist-mono',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  colorScheme: 'dark',
  themeColor: 'oklch(0.115 0 0)',
};

export const metadata: Metadata = {
  title: 'Basecamp',
  robots: { index: false, follow: false },
  description: 'Team operations for YETI Robotics.',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const auth = await getSession().catch(() => null);
  const user = auth?.user;
  const [access, zone] = user
    ? await Promise.all([getDashboardAccess(auth.session.impersonatedBy), getTeamTimeZone()])
    : [null, null];

  return (
    <html lang="en" className="dark" data-scroll-behavior="smooth">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        {user && auth.needsRefresh && <SessionRenewal />}
        {user && access && zone ? (
          <TeamTimeZoneContext value={zone}>
            <DashboardQueries
              viewer={[user.id, auth.session.impersonatedBy ?? '', ...access.scope]}
            >
              <DashboardNav
                user={user}
                impersonationBanner={
                  auth.session.impersonatedBy && <ImpersonationBanner name={user.name} />
                }
                seasonAccess={access.navigation}
                hasOwnRosterMembership={access.hasMembership}
              >
                {children}
              </DashboardNav>
            </DashboardQueries>
          </TeamTimeZoneContext>
        ) : (
          children
        )}
        <Toaster />
      </body>
    </html>
  );
}
