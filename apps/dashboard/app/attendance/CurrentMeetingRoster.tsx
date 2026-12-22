'use client';

import type { CurrentMeetingAttendance } from '@repo/contracts/attendance';
import { useLiveQuery } from '@/lib/use-live-query';

export function CurrentMeetingRoster({
  initial,
  updatedAt,
}: {
  initial: CurrentMeetingAttendance;
  updatedAt: number;
}) {
  const { query } = useLiveQuery<CurrentMeetingAttendance>({
    resource: 'attendance-current-meeting',
    enabled: true,
    initialData: initial,
    updatedAt,
    interval: 5000,
    async read(signal) {
      const response = await fetch('/api/attendance/records/current-meeting', {
        cache: 'no-store',
        signal,
      });
      if (!response.ok) throw new Error('Attendance unavailable');
      return response.json();
    },
  });
  if (!query.data || query.isError || query.isPaused) {
    return (
      <p role="alert" className="mt-8 text-muted-foreground">
        Live attendance is unavailable. Retrying automatically…
      </p>
    );
  }
  if (!query.data.activeMeeting) {
    return (
      <p role="status" className="mt-8 text-muted-foreground">
        No active meeting.
      </p>
    );
  }
  const { members } = query.data;
  // Duplicate display names are possible, and the response contains no member identifiers.
  const nameOccurrences = new Map<string, number>();
  return (
    <section className="mt-8" aria-labelledby="current-meeting-heading">
      <h2 id="current-meeting-heading" className="text-xl font-semibold">
        Current meeting attendance
      </h2>
      <p aria-live="polite" className="text-sm text-muted-foreground">
        {members.filter((member) => member.signedIn).length} signed in
      </p>
      <ul className="mt-4">
        {members.map((member) => {
          const occurrence = (nameOccurrences.get(member.name) ?? 0) + 1;
          nameOccurrences.set(member.name, occurrence);
          return (
            <li
              key={`${member.name}-${occurrence}`}
              className="flex items-center justify-between gap-4 border-t py-3"
            >
              <span>{member.name}</span>
              <span className={member.signedIn ? 'font-medium' : 'text-muted-foreground'}>
                {member.signedIn ? 'Signed in' : 'Not signed in'}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
