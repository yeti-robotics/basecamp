import { headers } from 'next/headers';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { getAttendanceOverview } from '@/lib/attendance';
import type { OutreachView } from '@/lib/outreach';
import { requireMember } from '@/lib/require-member';
import { OutreachDashboard } from './OutreachDashboard';

export const metadata = { title: 'Outreach | Basecamp' };

async function getOutreach(): Promise<OutreachView | null> {
  const cookie = (await headers()).get('cookie');
  if (!cookie) return null;
  try {
    const response = await fetch(
      `${process.env.API_INTERNAL_URL ?? 'http://localhost:8000'}/api/outreach`,
      { headers: { cookie }, cache: 'no-store' },
    );
    return response.ok ? ((await response.json()) as OutreachView) : null;
  } catch {
    return null;
  }
}

export default async function OutreachPage() {
  await requireMember();
  const [outreach, overview] = await Promise.all([getOutreach(), getAttendanceOverview()]);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto min-h-svh max-w-7xl px-5 py-6 sm:px-8 sm:py-8"
    >
      {outreach ? (
        <OutreachDashboard view={outreach} overview={overview} now={new Date().toISOString()} />
      ) : (
        <>
          <header>
            <h1 className="text-3xl font-semibold tracking-tight">Outreach</h1>
          </header>
          <Alert className="mt-6" variant="destructive">
            <AlertTitle>Outreach could not be loaded</AlertTitle>
            <AlertDescription>Reload the page to try again.</AlertDescription>
          </Alert>
        </>
      )}
    </main>
  );
}
