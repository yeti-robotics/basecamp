import { TEAM_TIME_ZONE } from '@/lib/team-time-zone';

export type { OwnAbsenceRequests, PendingAbsenceRequest } from '@repo/contracts/absences';

export const attendanceDateTime = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: TEAM_TIME_ZONE,
});
export function meetingDateTime(meeting: { startsAt: string; timeZone?: string | null }) {
  const start = new Date(meeting.startsAt);
  if (!meeting.timeZone) return attendanceDateTime.format(start);
  return (
    start.toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: meeting.timeZone,
    }) +
    ' ' +
    meeting.timeZone
  );
}
