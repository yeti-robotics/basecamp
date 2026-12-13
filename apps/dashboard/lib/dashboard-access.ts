import { getOwnRosterMembership } from './roster';
import { getSeasons } from './seasons';

// Navigation and the browser cache must agree on the viewer's effective permissions.
export async function getDashboardAccess(impersonatedBy?: string | null) {
  const seasonResult = await getSeasons();
  const seasonAccess = seasonResult.status === 'ok' ? seasonResult.view : null;
  const ownMembership = !seasonAccess?.canView
    ? await getOwnRosterMembership().catch(() => null)
    : null;

  const navigation = seasonAccess && {
    canView: seasonAccess.canView,
    canManage: seasonAccess.canManage,
    canManageTeamSettings: seasonAccess.canManage && !impersonatedBy,
    canManageAttendance: seasonAccess.canManageAttendance,
  };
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
