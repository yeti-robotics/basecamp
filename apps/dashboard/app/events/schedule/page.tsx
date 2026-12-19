import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/seasons';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { getTeamDateKey } from '../calendar-utils';
import { MeetingScheduleForm } from './MeetingScheduleForm';

export const metadata = { title: 'Schedule recurring meetings | Basecamp' };

export default async function SchedulePage() {
  await requireMember();
  const result = await getSeasons();
  const view = result.status === 'ok' ? result.view : null;
  const today =
    view?.canManage && view.seasons.length
      ? getTeamDateKey(Date.now(), await getTeamTimeZone())
      : null;
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-7 [&>*]:max-w-4xl">
      <Link
        href="/events"
        className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Events
      </Link>
      {view && today ? (
        <MeetingScheduleForm
          seasons={view.seasons}
          preferredSeasonId={view.currentSeasonId}
          today={today}
        />
      ) : (
        <div className="space-y-4">
          <h1 className="text-3xl font-semibold tracking-tight">Schedule recurring meetings</h1>
          <Alert>
            <AlertDescription>
              {!view
                ? 'Season information could not be loaded. Reload the page to try again.'
                : view.canManage
                  ? 'Create a season before scheduling meetings.'
                  : 'A Team Admin can schedule recurring meetings.'}
            </AlertDescription>
          </Alert>
        </div>
      )}
    </main>
  );
}
