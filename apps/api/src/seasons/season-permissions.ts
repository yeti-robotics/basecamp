import type { MembershipState, SeasonRole } from '../database/schema/enums.js';

export type SeasonPermission =
  | 'attendance.view'
  | 'attendance.manage'
  | 'roster.view'
  | 'season.bootstrap'
  | 'season.view'
  | 'team.manage';

const mentorPermissions = [
  'attendance.view',
  'attendance.manage',
  'roster.view',
  'season.view',
] as const;
const rolePermissions: Record<SeasonRole, readonly SeasonPermission[]> = {
  team_admin: [...mentorPermissions, 'team.manage'],
  mentor: mentorPermissions,
  student_leader: ['attendance.view'],
  student: ['attendance.view'],
};
const bootstrapPermissions = ['roster.view', 'season.bootstrap', 'season.view'] as const;

export type SeasonMembership = { role: SeasonRole; state: MembershipState };

export function seasonPermissions(
  membership: SeasonMembership | undefined,
  canBootstrap = false,
): ReadonlySet<SeasonPermission> {
  const grants = membership?.state === 'active' ? rolePermissions[membership.role] : [];
  if (grants.includes('season.view')) return new Set(grants);
  return new Set([...grants, ...(canBootstrap ? bootstrapPermissions : [])]);
}
