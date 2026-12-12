import { Suspense, use } from 'react';
import type { SessionSnapshot } from '@/lib/attendance-session';
import { WebAttendance } from './WebAttendance';

type Props = { session: Promise<SessionSnapshot>; className?: string };

export function AttendanceCard(props: Props) {
  return (
    <Suspense
      fallback={
        <p role="status" className="p-5 text-sm">
          Loading your session…
        </p>
      }
    >
      <SessionForm {...props} />
    </Suspense>
  );
}

function SessionForm({ session, className }: Props) {
  return <WebAttendance initialSession={use(session)} className={className} />;
}
