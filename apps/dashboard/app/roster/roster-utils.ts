import { toCsv } from '@/lib/csv';
import { displayName, secondaryName } from '@/lib/member-name';
import type { RosterMember, RosterSeason } from '@/lib/roster';

export const roleLabels: Record<RosterMember['role'], string> = {
  team_admin: 'Team Admin',
  mentor: 'Mentor',
  student_leader: 'Student Leader',
  student: 'Student',
};

export const experienceLabels = { rookie: 'Rookie', veteran: 'Veteran' };

export function memberDescription(member: RosterMember) {
  return secondaryName(member)
    ? `identity-${member.id} account-${member.id}`
    : `account-${member.id}`;
}

export interface RosterFilters {
  search: string;
  role: RosterMember['role'] | 'all';
  experience: RosterMember['studentExperience'] | 'all';
  status: RosterMember['state'] | 'all';
  account: 'all' | 'enabled' | 'suspended';
}

export const defaultRosterFilters: RosterFilters = {
  search: '',
  role: 'all',
  experience: 'all',
  status: 'active',
  account: 'all',
};

// Return members that satisfy every active filter.
export function filterRosterMembers(
  members: RosterMember[],
  filters: RosterFilters,
): RosterMember[] {
  const searchWords = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return members.filter((member) => {
    if (filters.role !== 'all' && member.role !== filters.role) return false;
    if (filters.experience !== 'all' && member.studentExperience !== filters.experience)
      return false;
    if (filters.status !== 'all' && member.state !== filters.status) return false;
    if (
      filters.account !== 'all' &&
      Boolean(member.suspended) !== (filters.account === 'suspended')
    )
      return false;
    if (!searchWords.length) return true;
    const name = `${member.name} ${member.preferredName ?? ''}`.toLowerCase();
    return searchWords.every((word) => name.includes(word));
  });
}

// Generate a CSV report containing the supplied roster members.
export function createRosterCsv(members: RosterMember[], season: RosterSeason): string {
  return toCsv([
    [
      'Preferred Name',
      'Account Name',
      'Role',
      'Experience',
      'Membership Status',
      'Account Suspended',
      'Season',
    ],
    ...members.map((member) => [
      displayName(member),
      member.name.trim(),
      member.role,
      member.studentExperience ?? '',
      member.state,
      member.suspended ? 'Yes' : 'No',
      season.name,
    ]),
  ]);
}
