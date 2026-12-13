import { Injectable } from '@nestjs/common';
import type { AppDatabase } from './database.service.js';
import { teamSettings } from './schema/team-settings.js';

export async function readTeamTimeZone(db: Pick<AppDatabase, 'select'>) {
  const [settings] = await db.select().from(teamSettings).limit(1);
  return settings?.timeZone ?? 'America/New_York';
}

@Injectable()
export class TeamTimeZone {
  get = readTeamTimeZone;
}
