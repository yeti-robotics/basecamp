import { Temporal } from '@js-temporal/polyfill';
import { getPresentMembers } from '@/lib/attendance';
import { teamTimeToIso } from '@/lib/dates';
import { requireMember } from '@/lib/require-member';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { Roster } from './Roster';

export const metadata = { title: 'Who’s signed in | Basecamp' };

async function load(at: string | undefined, zone: string) {
  if (at === undefined) return getPresentMembers();
  try {
    // Relative shortcuts preserve the exact instant across a repeated daylight-saving hour.
    const iso = at.endsWith('Z') ? Temporal.Instant.from(at).toString() : teamTimeToIso(at, zone);
    if (Date.parse(iso) > Date.now()) return 'invalid';
    return getPresentMembers(iso);
  } catch {
    return 'invalid';
  }
}

export default async function PresentPage({
  searchParams,
}: {
  searchParams: Promise<{ at?: string | string[] }>;
}) {
  await requireMember();
  const params = await searchParams;
  const at = Array.isArray(params.at) ? '' : params.at;
  const zone = await getTeamTimeZone();
  const result = await load(at, zone);
  return (
    <main id="main-content" tabIndex={-1} className="dashboard-page max-w-4xl py-6 sm:py-4">
      <h1 className="sr-only">Who’s signed in</h1>
      <Roster initial={result} at={at} />
    </main>
  );
}
