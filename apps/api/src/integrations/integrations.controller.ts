import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AllowAnonymous, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { TeamAdminGuard } from '../access/team-admin.guard.js';
import { IntegrationsService } from './integrations.service.js';
import { catalog, importEvent, readEvents, resolve } from './outreach-import.js';

function admin(session: UserSession) {
  if ('impersonatedBy' in session.session && session.session.impersonatedBy)
    throw new ForbiddenException('Stop impersonating before managing integrations');
  return session.user.id;
}
@Controller('api/integrations/tokens')
@UseGuards(ActiveAccountGuard, TeamAdminGuard)
export class IntegrationsController {
  constructor(private readonly service: IntegrationsService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Session() session: UserSession) {
    admin(session);
    return this.service.list();
  }
  @Post()
  @Header('Cache-Control', 'private, no-store')
  create(@Session() session: UserSession, @Body() body: unknown) {
    return this.service.create(admin(session), body);
  }
  @Post(':id/rotate')
  @Header('Cache-Control', 'private, no-store')
  rotate(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.service.change(admin(session), id, 'rotate');
  }
  @Post(':id/revoke')
  revoke(@Session() session: UserSession, @Param('id', ParseIntPipe) id: number) {
    return this.service.change(admin(session), id, 'revoke');
  }
}

// Bypass browser session authentication only. Every operation verifies a scoped service token.
@Controller('api/imports')
@AllowAnonymous()
export class ImportsController {
  constructor(private readonly service: IntegrationsService) {}
  @Get('catalog')
  @Header('Cache-Control', 'private, no-store')
  catalog(@Headers('authorization') header: string) {
    return this.service.authenticated(header, 'outreach:programs:read', catalog);
  }
  @Post('resolve')
  resolve(@Headers('authorization') header: string, @Body() body: unknown) {
    return this.service.authenticated(header, 'members:resolve', (tx) => resolve(tx, body));
  }
  @Get('outreach')
  @Header('Cache-Control', 'private, no-store')
  read(@Headers('authorization') header: string) {
    return this.service.authenticated(header, 'outreach:read', readEvents);
  }
  @Put('outreach')
  write(@Headers('authorization') header: string, @Body() body: unknown) {
    return this.service.authenticated(header, 'outreach:import', (tx, client) =>
      importEvent(tx, client, body),
    );
  }
  @Post('report')
  report(@Headers('authorization') header: string, @Body() body: unknown) {
    return this.service.authenticated(header, null, (tx, client) =>
      this.service.report(tx, client, body),
    );
  }
}
