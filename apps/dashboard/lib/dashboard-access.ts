import { getOwnRosterMembership } from './roster';
import { getSeasons } from './seasons';

// Navigation and the browser cache must agree on the viewer's effective permissions.
export async function getDashboardAccess(impersonatedBy?: string | null) {
  const seasonResult = await getSeasons();
  const seasonAccess = seasonResult.status === 'ok' ? seasonResult.view : null;
  const ownMembership =
    !seasonAccess?.canView || seasonAccess.canBootstrap
      ? await getOwnRosterMembership().catch(() => null)
      : null;

  const canViewAttendance = Boolean(
    seasonAccess?.canManageAttendance ||
      (ownMembership?.state === 'active' &&
        !ownMembership.suspended &&
        (ownMembership.role === 'student' || ownMembership.role === 'student_leader')),
  );
  const navigation =
    seasonAccess || canViewAttendance
      ? {
          canView: Boolean(seasonAccess?.canView),
          canManage: Boolean(seasonAccess?.canManage),
          canManageTeamSettings: Boolean(seasonAccess?.canManage && !impersonatedBy),
          canManageAttendance: Boolean(seasonAccess?.canManageAttendance),
          canViewAttendance,
        }
      : null;
  return {
    navigation,
    hasMembership: Boolean(ownMembership),
    scope: [
      String(seasonAccess?.currentSeasonId ?? ''),
      JSON.stringify([
        seasonResult.status,
        navigation,
        seasonAccess?.canBootstrap,
        ownMembership?.id,
        ownMembership?.role,
        ownMembership?.state,
        ownMembership?.suspended,
      ]),
    ],
  };
}
