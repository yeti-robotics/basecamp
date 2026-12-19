import { getEvents, type TeamEvent } from './events';
import { displayName } from './member-name';
import { getActiveRosterMembers } from './roster';

export type AttendanceEditorOptions = {
  members: { userId: string; name: string }[];
  events: TeamEvent[];
};

export async function getAttendanceEditorOptions(): Promise<AttendanceEditorOptions | null> {
  const [roster, events] = await Promise.all([getActiveRosterMembers(), getEvents()]);
  if (!roster || !events) return null;
  const members = roster
    .map((member) => ({ userId: member.userId, name: displayName(member) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { members, events };
}
