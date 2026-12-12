import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Toaster } from '@/components/ui/sonner';
import { getSession } from '@/lib/auth';
import { getOwnRosterMembership } from '@/lib/roster';
import { getSeasons } from '@/lib/seasons';
import { DashboardNav } from './DashboardNav';
import { ImpersonationBanner } from './ImpersonationBanner';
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
  description: 'Team operations for YETI Robotics.',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const auth = await getSession().catch(() => null);
  const user = auth?.user;
  const seasonResult = user ? await getSeasons() : null;
  const seasonAccess = seasonResult?.status === 'ok' ? seasonResult.view : null;
  const ownMembership =
    user && !seasonAccess?.canView ? await getOwnRosterMembership().catch(() => null) : null;

  return (
    <html lang="en" className="dark" data-scroll-behavior="smooth">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        {user ? (
          <DashboardNav
            user={user}
            impersonationBanner={
              auth.session.impersonatedBy && <ImpersonationBanner name={user.name} />
            }
            seasonAccess={
              seasonAccess && {
                canView: seasonAccess.canView,
                canManage: seasonAccess.canManage,
                canManageAttendance: seasonAccess.canManageAttendance,
              }
            }
            hasOwnRosterMembership={Boolean(ownMembership)}
          >
            {children}
          </DashboardNav>
        ) : (
          children
        )}
        <Toaster />
      </body>
    </html>
  );
}
