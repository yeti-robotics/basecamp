import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { z } from 'zod';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { TeamAdminGuard } from '../access/team-admin.guard.js';
import { credentials } from '../auth/discord-oauth-credentials.js';
import { AdmissionService } from './admission.service.js';

const discordId = z.string().regex(/^\d{17,20}$/);
const invitation = z.strictObject({ discordId });
const settings = z.strictObject({ policy: z.enum(['guild', 'invite']) });

function actor({ session, user }: UserSession) {
  if ('impersonatedBy' in session && session.impersonatedBy) {
    throw new ForbiddenException('Stop impersonating before managing admission.');
  }
  return { userId: user.id, sessionId: session.id };
}

@Controller('api/access/admission')
@UseGuards(ActiveAccountGuard, TeamAdminGuard)
export class AdmissionController {
  constructor(private readonly admission: AdmissionService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  status(@Session() session: UserSession) {
    return this.admission.status(actor(session));
  }

  @Put()
  @Header('Cache-Control', 'private, no-store')
  setPolicy(@Session() session: UserSession, @Body() body: unknown) {
    const parsed = settings.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Choose an admission policy.');
    return this.admission.setPolicy(actor(session), parsed.data.policy);
  }

  @Get('oauth')
  @Header('Cache-Control', 'private, no-store')
  oauthStatus(@Session() session: UserSession) {
    return this.admission.oauthStatus(actor(session));
  }

  @Put('oauth')
  @Header('Cache-Control', 'private, no-store')
  stageOAuth(@Session() session: UserSession, @Body() body: unknown) {
    const parsed = credentials.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Enter a valid Discord client ID and secret.');
    return this.admission.stageOAuth(actor(session), parsed.data);
  }

  @Put('server')
  @Header('Cache-Control', 'private, no-store')
  setServer(@Session() session: UserSession, @Body() body: unknown) {
    const parsed = z.strictObject({ guildId: discordId }).safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Enter a Discord server ID of 17 to 20 digits.');
    return this.admission.setServer(actor(session), parsed.data.guildId);
  }

  @Post('invitations')
  @Header('Cache-Control', 'private, no-store')
  invite(@Session() session: UserSession, @Body() body: unknown) {
    const parsed = invitation.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Enter a Discord user ID of 17 to 20 digits.');
    return this.admission.invite(actor(session), parsed.data.discordId);
  }

  @Delete('invitations/:discordId')
  @Header('Cache-Control', 'private, no-store')
  revoke(@Session() session: UserSession, @Param('discordId') id: string) {
    if (!discordId.safeParse(id).success) throw new BadRequestException('Invalid Discord user ID.');
    return this.admission.revoke(actor(session), id);
  }
}
