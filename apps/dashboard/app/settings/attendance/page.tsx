import { ExternalLink } from 'lucide-react';
import { headers } from 'next/headers';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { attendanceDay, attendanceTime } from '@/lib/attendance-format';
import { requireMember } from '@/lib/require-member';
import { DisplayPasswordDialog } from './DisplayPasswordDialog';

export const metadata = { title: 'Attendance settings | Basecamp' };

type AttendanceSettings = {
  displayPasswordConfigured: boolean;
  updatedAt: string | null;
  updatedBy: { name: string } | null;
};

async function getSettings(): Promise<AttendanceSettings | null> {
  const cookie = (await headers()).get('cookie');
  if (!cookie) return null;
  const api = process.env.API_INTERNAL_URL ?? 'http://localhost:8000';
  try {
    const response = await fetch(`${api}/api/settings/attendance`, {
      headers: { cookie },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export default async function AttendanceSettingsPage() {
  await requireMember();
  const settings = await getSettings();
  const changed = settings?.updatedAt ? new Date(settings.updatedAt) : null;

  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight">Attendance settings</h1>
      {settings ? (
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
                      {attendanceDay.format(changed)} at {attendanceTime.format(changed)} ET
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
      ) : (
        <p>Attendance settings are unavailable. Check your Team Admin access or try again later.</p>
      )}
    </main>
  );
}
