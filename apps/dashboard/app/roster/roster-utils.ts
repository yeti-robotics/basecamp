import { toCsv } from '@/lib/csv';
import { displayName, secondaryName } from '@/lib/member-name';
import type { RosterMember, RosterSeason } from '@/lib/roster';

export const roleLabels: Record<RosterMember['role'], string> = {
  team_admin: 'Team Admin',
  mentor: 'Mentor',
  student_leader: 'Student Leader',
  student: 'Student',
};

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
  // Normalize search input to ignore capitalization and extra spaces.
  const searchWords = filters.search.trim().toLowerCase().split(/\s+/);

  return members.filter((member) => {
    const memberName = `${member.name} ${member.preferredName ?? ''}`.toLowerCase();

    const matchesSearch = searchWords.every((word) => memberName.includes(word));

    const matchesRole = filters.role === 'all' || member.role === filters.role;

    const matchesExperience =
      filters.experience === 'all' || member.studentExperience === filters.experience;

    // Account suspension is separate from season membership status.
    const matchesStatus = filters.status === 'all' || member.state === filters.status;
    const matchesAccount =
      filters.account === 'all' || Boolean(member.suspended) === (filters.account === 'suspended');

    return matchesSearch && matchesRole && matchesExperience && matchesStatus && matchesAccount;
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
