import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { AccessService } from './access.service.js';
import { AuthenticatedActorId } from './authenticated-actor.decorator.js';
import { SessionGuard } from './session.guard.js';
import { TeamAdminGuard } from './team-admin.guard.js';

@Controller('api/access/users')
@UseGuards(SessionGuard, TeamAdminGuard)
export class AccessController {
  constructor(private readonly access: AccessService) {}

  @Post(':userId/suspend')
  async suspend(
    @AuthenticatedActorId() actorId: string,
    @Param('userId') userId: string,
    @Body() body: { reason?: string },
  ) {
    await this.access.suspend(actorId, userId, body?.reason);
    return { userId, suspended: true };
  }

  @Post(':userId/restore')
  async restore(@AuthenticatedActorId() actorId: string, @Param('userId') userId: string) {
    await this.access.restore(actorId, userId);
    return { userId, suspended: false };
  }
}
