'use client';
import { createContext, useContext } from 'react';
import { TEAM_TIME_ZONE, teamZoneLabel } from './team-time-zone';

export const TeamTimeZoneContext = createContext(TEAM_TIME_ZONE as string);

export function useTeamTimeZone() {
  const teamZone = useContext(TeamTimeZoneContext);
  return {
    teamZone,
    zoneLabel: teamZoneLabel(teamZone),
    zoneName: teamZone === 'America/New_York' ? 'Eastern time' : teamZone,
  };
}
