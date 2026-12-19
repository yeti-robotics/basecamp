import { Suspense } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { getAttendanceOverview } from '@/lib/attendance';
import type { OutreachView } from '@/lib/outreach';
import { getOutreach, getPrograms } from '@/lib/outreach-server';
import { requireMember } from '@/lib/require-member';
import { OutreachDashboard } from './OutreachDashboard';
import { Programs } from './Programs';
import { SeasonProgress } from './SeasonProgress';

export const metadata = { title: 'Outreach | Basecamp' };

type Params = Record<string, string | string[] | undefined>;

async function ProgramSection({
  view,
  now,
  params,
}: {
  view: OutreachView;
  now: string;
  params: Params;
}) {
  const result = await getPrograms();
  const id =
    typeof params.programId === 'string' && /^[1-9][0-9]*$/.test(params.programId)
      ? Number(params.programId)
      : null;
  const attendance = view.canManage && params.detail === 'attendance';
  return (
    <Programs
      view={view}
      now={now}
      result={result}
      programId={Number.isSafeInteger(id) ? id : null}
      initialTab={attendance ? 'Attendance' : 'Schedule'}
    />
  );
}

async function ProgressSection({
  overview,
}: {
  overview: ReturnType<typeof getAttendanceOverview>;
}) {
  return <SeasonProgress overview={await overview} />;
}

export default async function OutreachPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireMember();
  const overview = getAttendanceOverview();
  const [result, params] = await Promise.all([getOutreach(), searchParams]);
  const now = new Date().toISOString();
  const view = 'data' in result ? result.data : null;
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page min-h-svh">
      {view ? (
        <OutreachDashboard
          view={view}
          now={now}
          progress={
            view.canRegister && (
              <Suspense key="progress" fallback={<p role="status">Loading outreach progress…</p>}>
                <ProgressSection overview={overview} />
              </Suspense>
            )
          }
          programs={
            params.tab === 'programs' &&
            (view.canManage || view.canRegister) && (
              <Suspense
                key={String(params.programId)}
                fallback={<p role="status">Loading programs…</p>}
              >
                <ProgramSection view={view} now={now} params={params} />
              </Suspense>
            )
          }
        />
      ) : (
        <>
          <header>
            <h1 className="text-3xl font-semibold tracking-tight">Outreach</h1>
          </header>
          <Alert className="mt-6" variant="destructive">
            <AlertTitle>Outreach could not be loaded</AlertTitle>
            <AlertDescription>
              {'error' in result && result.error === 'forbidden'
                ? 'You do not have access to outreach.'
                : 'Reload the page to try again.'}
            </AlertDescription>
          </Alert>
        </>
      )}
    </main>
  );
}
