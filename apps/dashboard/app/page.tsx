import { Suspense } from 'react';
import { getAttendanceOverview } from '@/lib/attendance';
import type { SessionUser } from '@/lib/auth';
import { requireMember } from '@/lib/require-member';
import DashboardLoading from './DashboardLoading';
import { DashboardOverview } from './DashboardOverview';

export default async function HomePage() {
  const { session, profile } = await requireMember();

  return (
    <Suspense fallback={<DashboardLoading />}>
      <MemberOverview user={{ ...session.user, name: profile.preferredName }} />
    </Suspense>
  );
}

async function MemberOverview({ user }: { user: SessionUser }) {
  const attendance = await getAttendanceOverview();
  return <DashboardOverview user={user} attendance={attendance} />;
}
