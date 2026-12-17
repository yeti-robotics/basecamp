import { requireMember } from '@/lib/require-member';
import { getSeasons } from '@/lib/seasons';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { TimeZoneForm } from './TimeZoneForm';

export const metadata = { title: 'Team time zone | Basecamp' };

export default async function TimeZonePage() {
  const { session } = await requireMember();
  const result = await getSeasons();
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">Team time zone</h1>
      {session.session.impersonatedBy ? (
        <p role="alert">Stop impersonating before changing the team time zone.</p>
      ) : result.status === 'unavailable' ? (
        <p role="alert">Settings are unavailable. Try again later.</p>
      ) : result.status === 'ok' && result.view.canManage ? (
        <TimeZoneForm current={await getTeamTimeZone()} />
      ) : (
        <p role="alert">Only Team Admins can change the team time zone.</p>
      )}
    </main>
  );
}
