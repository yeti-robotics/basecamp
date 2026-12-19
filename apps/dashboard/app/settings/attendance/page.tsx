import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { attendanceDay, attendanceTime } from '@/lib/attendance-format';
import { getAttendanceSettings } from '@/lib/attendance-settings';
import { requireMember } from '@/lib/require-member';
import { teamZoneLabel } from '@/lib/team-time-zone';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { CreditRules } from './CreditRules';
import { DisplayPasswordDialog } from './DisplayPasswordDialog';

export const metadata = { title: 'Attendance settings | Basecamp' };

export default async function AttendanceSettingsPage() {
  await requireMember();
  const [teamZone, settings] = await Promise.all([getTeamTimeZone(), getAttendanceSettings()]);
  const changed = settings?.updatedAt ? new Date(settings.updatedAt) : null;

  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight">Attendance settings</h1>
      {settings ? (
        <>
          <CreditRules rules={settings.creditRules} />
          <Card>
            <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1.5">
                <CardTitle>Attendance display</CardTitle>
                <CardDescription>
                  Manage access to the attendance code shown at the facility.
                </CardDescription>
              </div>
              <Button asChild variant="outline">
                <a href="/attendance/display" target="_blank" rel="noopener noreferrer">
                  Open attendance display <ExternalLink aria-hidden="true" />
                </a>
              </Button>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Password</dt>
                <dd>
                  {settings.displayPasswordConfigured
                    ? 'Configured'
                    : 'Set a password to enable the display.'}
                </dd>
                {changed && (
                  <>
                    <dt className="text-muted-foreground">Last changed</dt>
                    <dd>
                      <time dateTime={changed.toISOString()}>
                        {attendanceDay(teamZone).format(changed)} at{' '}
                        {attendanceTime(teamZone).format(changed)} {teamZoneLabel(teamZone)}
                      </time>
                    </dd>
                  </>
                )}
                {settings.updatedBy && (
                  <>
                    <dt className="text-muted-foreground">Changed by</dt>
                    <dd className="break-words">{settings.updatedBy.name}</dd>
                  </>
                )}
              </dl>
              <DisplayPasswordDialog configured={settings.displayPasswordConfigured} />
            </CardContent>
          </Card>
        </>
      ) : (
        <p>Attendance settings are unavailable. Check your Team Admin access or try again later.</p>
      )}
    </main>
  );
}
