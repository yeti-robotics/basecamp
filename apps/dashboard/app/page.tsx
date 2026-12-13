import { headers } from 'next/headers';
import { Suspense } from 'react';
import { getAttendanceOverview, getAttendanceSession } from '@/lib/attendance';
import { memberName } from '@/lib/member-name';
import { requireMember } from '@/lib/require-member';
import { getTeamTimeZone } from '@/lib/team-time-zone-server';
import { AttendanceCard } from './AttendanceCard';
import DashboardLoading from './DashboardLoading';
import { DashboardOverview } from './DashboardOverview';

export const metadata = { title: 'Overview | Basecamp' };

export default async function HomePage() {
  const { profile } = await requireMember();

  return (
    <Suspense fallback={<DashboardLoading />}>
      <MemberOverview firstName={memberName(profile).firstName} />
    </Suspense>
  );
}

async function MemberOverview({ firstName }: { firstName: string }) {
  const session = getAttendanceSession();
  const justOnboarded = (await headers()).get('x-basecamp-welcome') === '1';
  const attendance = await getAttendanceOverview();
  return (
    <DashboardOverview
      teamZone={await getTeamTimeZone()}
      justOnboarded={justOnboarded}
      firstName={firstName}
      attendance={attendance}
      checkIn={<AttendanceCard session={session} />}
    />
  );
}
