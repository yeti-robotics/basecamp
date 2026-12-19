import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { getAttendanceEditorOptions } from '@/lib/attendance-editor';
import {
  type AttendanceRecordSearch,
  getAttendanceRecords,
  recordQuery,
} from '@/lib/attendance-records';
import { requireMember } from '@/lib/require-member';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { AttendanceManager } from './AttendanceManager';

export const metadata = { title: 'Attendance | Basecamp' };

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<AttendanceRecordSearch>;
}) {
  // Require an authenticated Basecamp member.
  await requireMember();

  const params = await searchParams;

  // Normalize the search parameters before querying the API.
  const search: AttendanceRecordSearch = {
    q: typeof params.q === 'string' ? params.q : undefined,
    from: typeof params.from === 'string' ? params.from : undefined,
    to: typeof params.to === 'string' ? params.to : undefined,
    session: typeof params.session === 'string' ? params.session : undefined,
    status: typeof params.status === 'string' ? params.status : undefined,
  };

  const zone = await getTeamTimeZone();
  const result = await getAttendanceRecords(search, zone);

  // Use the same normalized filters for the attendance export.
  const exportQuery = recordQuery(search, zone).toString();

  return (
    <div className="min-h-svh bg-background text-foreground">
      <main id="main-content" tabIndex={-1} className="dashboard-page min-h-svh">
        {(!result || result === 'forbidden') && (
          <header>
            <h1 className="text-3xl font-semibold tracking-tight">Attendance</h1>
          </header>
        )}

        {result === 'forbidden' ? (
          <Alert className="mt-8">
            <AlertTitle>Attendance management is for mentors</AlertTitle>

            <AlertDescription>
              Only active mentors and Team Admins can view, correct, and export team attendance.
              Your own hours are on the dashboard.
            </AlertDescription>
          </Alert>
        ) : result ? (
          <AttendanceManager
            key={JSON.stringify(search)}
            records={result.records}
            truncated={result.truncated}
            editorOptions={getAttendanceEditorOptions()}
            search={search}
            exportQuery={exportQuery}
          />
        ) : (
          <Alert className="mt-8">
            <AlertTitle>Attendance could not be loaded</AlertTitle>

            <AlertDescription>Reload the page to try again.</AlertDescription>
          </Alert>
        )}
      </main>
    </div>
  );
}
