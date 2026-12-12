import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { getEvents } from '@/lib/events';
import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/seasons';
import { EventsView } from './EventsView';

export const metadata = { title: 'Calendar | Basecamp' };

function parseCalendarDate(value: string | string[] | undefined) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;

  const date = new Date(`${value}T00:00:00.000Z`);
  // The calendar's numeric Date constructors interpret years 0 through 99 as 1900 through 1999.
  if (date.getUTCFullYear() >= 100 && date.toISOString().slice(0, 10) === value) return value;
}

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  await requireMember();

  const now = new Date().toISOString();
  const [events, seasonResult, params] = await Promise.all([
    getEvents(),
    getSeasons(),
    searchParams,
  ]);
  const seasonView = seasonResult.status === 'ok' ? seasonResult.view : null;
  const initialDate = parseCalendarDate(params.date);

  return (
    <div className="min-h-svh bg-background text-foreground">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto min-h-svh max-w-7xl px-5 py-6 sm:px-8 sm:py-8"
      >
        {events ? (
          <EventsView
            key={initialDate}
            events={events}
            now={now}
            initialDate={initialDate}
            canManage={seasonView?.canManage ?? false}
            seasons={seasonView?.seasons ?? []}
          />
        ) : (
          <>
            <header>
              <h1 className="text-3xl font-semibold tracking-tight">Calendar</h1>
            </header>
            <Alert className="mt-6">
              <AlertTitle>Events could not be loaded</AlertTitle>
              <AlertDescription>Reload the page to try again.</AlertDescription>
            </Alert>
          </>
        )}
      </main>
    </div>
  );
}
