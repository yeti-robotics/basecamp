import { dateFormatterByZone, TEAM_TIME_ZONE } from '@/lib/team-time-zone';

export type { OwnAbsenceRequests, PendingAbsenceRequest } from '@repo/contracts/absences';

export const attendanceDateTime = dateFormatterByZone('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
export function meetingDateTime(
  meeting: { startsAt: string; timeZone?: string | null },
  teamZone = TEAM_TIME_ZONE,
) {
  const start = new Date(meeting.startsAt);
  if (!meeting.timeZone) return attendanceDateTime(teamZone).format(start);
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
