import { Injectable } from '@nestjs/common';
import type { AppDatabase } from './database.service.js';
import { teamSettings } from './schema/team-settings.js';

export const defaultTeamTimeZone = 'America/New_York';

export async function readTeamTimeZone(db: Pick<AppDatabase, 'select'>) {
  const [settings] = await db.select().from(teamSettings).limit(1);
  return settings?.timeZone ?? defaultTeamTimeZone;
}

@Injectable()
export class TeamTimeZone {
  get = readTeamTimeZone;
}
