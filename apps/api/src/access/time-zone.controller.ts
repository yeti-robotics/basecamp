import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service.js';
import { teamSettings } from '../database/schema/team-settings.js';
import { readTeamTimeZone } from '../database/team-time-zone.js';
import { ActiveAccountGuard } from './active-account.guard.js';
import { TeamAdminGuard } from './team-admin.guard.js';

const zones = new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]);
const input = z.strictObject({ timeZone: z.string().refine((zone) => zones.has(zone)) });

@Controller('api/access/time-zone')
@UseGuards(ActiveAccountGuard)
export class TimeZoneController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read() {
    return { timeZone: await readTeamTimeZone(this.database.db) };
  }

  @Put()
  @UseGuards(TeamAdminGuard)
  async save(@Session() { session }: UserSession, @Body() body: unknown) {
    if ('impersonatedBy' in session && session.impersonatedBy)
      throw new ForbiddenException('Stop impersonating before changing the team time zone.');
    const parsed = input.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Choose a valid IANA time zone.');
    const values = parsed.data;
    await this.database.db
      .insert(teamSettings)
      .values(values)
      .onConflictDoUpdate({ target: teamSettings.id, set: values });
    return values;
  }
}
