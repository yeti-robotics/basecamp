import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/season-render';
import { getTeamDateKey } from '../calendar-utils';
import { MeetingScheduleForm } from './MeetingScheduleForm';

export default async function SchedulePage() {
  await requireMember();
  const result = await getSeasons();
  const view = result.status === 'ok' ? result.view : null;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto max-w-4xl space-y-7 px-5 py-8 sm:px-8 sm:py-12"
    >
      <Link
        href="/events"
        className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Events
      </Link>
      {view?.canManage && view.seasons.length > 0 ? (
        <MeetingScheduleForm
          seasons={view.seasons}
          preferredSeasonId={view.currentSeasonId}
          today={getTeamDateKey(new Date().toISOString())}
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
