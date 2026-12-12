import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { AccessService } from './access.service.js';
import { ActiveAccountGuard } from './active-account.guard.js';
import { TeamAdminGuard } from './team-admin.guard.js';

@Controller('api/access/users')
@UseGuards(ActiveAccountGuard, TeamAdminGuard)
export class AccessController {
  constructor(private readonly access: AccessService) {}

  @Post(':userId/suspend')
  async suspend(
    @Session() session: UserSession,
    @Param('userId') userId: string,
    @Body() body: { reason?: string },
  ) {
    await this.access.suspend(session.user.id, userId, body?.reason);
    return { userId, suspended: true };
  }

  @Post(':userId/restore')
  async restore(@Session() session: UserSession, @Param('userId') userId: string) {
    await this.access.restore(session.user.id, userId);
    return { userId, suspended: false };
  }
}
