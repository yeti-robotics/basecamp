export const TEAM_TIME_ZONE = process.env.BASECAMP_TIME_ZONE ?? 'America/New_York';
export const zoneName = TEAM_TIME_ZONE === 'America/New_York' ? 'Eastern time' : TEAM_TIME_ZONE;
export const zoneLabel = TEAM_TIME_ZONE === 'America/New_York' ? 'ET' : TEAM_TIME_ZONE;
