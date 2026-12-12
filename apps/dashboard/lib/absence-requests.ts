export type { OwnAbsenceRequests, PendingAbsenceRequest } from '@repo/contracts/absences';

export const attendanceDateTime = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/New_York',
});
