import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Toaster } from '@/components/ui/sonner';
import { getSession } from '@/lib/auth';
import { defaults, palette, tabIcon } from '@/lib/branding';
import { BrandContext, ModeContext } from '@/lib/branding-context';
import { getBranding, getMode } from '@/lib/branding-server';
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

export async function generateViewport(): Promise<Viewport> {
  const mode = await getMode();
  return {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    interactiveWidget: 'resizes-content',
    colorScheme: mode,
    themeColor: mode === 'dark' ? '#050505' : '#ffffff',
  };
}
export async function generateMetadata(): Promise<Metadata> {
  const brand = (await getBranding()) ?? defaults;
  return {
    icons: { icon: tabIcon(brand) },
    title: 'Basecamp',
    robots: { index: false, follow: false },
    description: `Team operations for ${brand.name}.`,
  };
}
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [auth, settings, mode] = await Promise.all([
    getSession().catch(() => null),
    getBranding(),
    getMode(),
  ]);
  const brand = settings ?? defaults;
  const { action, ink } = palette(brand, mode);
  const style = {
    '--primary': action,
    '--primary-foreground': ink,
    '--sidebar-primary-foreground': ink,
    '--ring': action,
    '--brand-accent': action,
  } as React.CSSProperties;
  const user = auth?.user;
  const [access, zone] = user
    ? await Promise.all([getDashboardAccess(auth.session.impersonatedBy), getTeamTimeZone()])
    : [null, null];

  return (
    <html lang="en" className={mode} style={style} data-scroll-behavior="smooth">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        <ModeContext value={mode}>
          <BrandContext value={brand}>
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
            <Toaster theme={mode} />{' '}
          </BrandContext>
        </ModeContext>
      </body>
    </html>
  );
}
