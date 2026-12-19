import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { z } from 'zod';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { TeamAdminGuard } from '../access/team-admin.guard.js';
import { GoogleSettingsService } from './google-settings.service.js';

const connection = z.strictObject({
  spreadsheetUrl: z.string().trim().max(4096),
  credentials: z.looseObject({ type: z.literal('service_account') }).optional(),
});
const settings = connection.extend({ enabled: z.boolean() });
const selection = z
  .strictObject({
    seasonId: z.number().int().positive().optional(),
    all: z.literal(true).optional(),
  })
  .refine((value) => !(value.seasonId && value.all));

function admin({ session, user }: UserSession) {
  if ('impersonatedBy' in session && session.impersonatedBy)
    throw new ForbiddenException('Stop impersonating before managing Google.');
  return user.id;
}

@Controller('api/integrations/google')
@UseGuards(ActiveAccountGuard, TeamAdminGuard)
export class GoogleController {
  constructor(private readonly google: GoogleSettingsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  read(@Session() session: UserSession) {
    admin(session);
    return this.google.status();
  }

  @Post('test')
  @HttpCode(200)
  async test(@Session() session: UserSession, @Body() body: unknown) {
    admin(session);
    const input = connection.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Check the spreadsheet URL and service account JSON file.');
    await this.google.test(input.data);
    return { ok: true };
  }

  @Put()
  save(@Session() session: UserSession, @Body() body: unknown) {
    const actor = admin(session);
    const input = settings.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Check the spreadsheet URL and service account JSON file.');
    return this.google.save(actor, input.data);
  }

  @Post('sync')
  @HttpCode(202)
  sync(@Session() session: UserSession, @Body() body: unknown) {
    const actor = admin(session);
    const input = selection.safeParse(body);
    if (!input.success) throw new BadRequestException('Choose a season or all seasons.');
    return this.google.sync(actor, input.data);
  }

  @Delete()
  disconnect(@Session() session: UserSession) {
    return this.google.disconnect(admin(session));
  }
}
