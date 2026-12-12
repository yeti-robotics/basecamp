import { Body, Controller, ForbiddenException, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { AccessService } from './access.service.js';
import { SessionValidationService } from './session-validation.service.js';

@Controller('api/access/users')
export class AccessController {
  constructor(
    private readonly sessions: SessionValidationService,
    private readonly access: AccessService,
    private readonly authorization: SeasonAuthorizationService,
  ) {}

  @Post(':userId/suspend')
  async suspend(
    @Req() request: Request,
    @Param('userId') userId: string,
    @Body() body: { reason?: string },
  ) {
    const actorId = await this.adminActor(request);
    await this.access.suspend(actorId, userId, body?.reason);
    return { userId, suspended: true };
  }

  @Post(':userId/restore')
  async restore(@Req() request: Request, @Param('userId') userId: string) {
    const actorId = await this.adminActor(request);
    await this.access.restore(actorId, userId);
    return { userId, suspended: false };
  }

  private async adminActor(request: Request): Promise<string> {
    const { userId } = await this.sessions.requireSession(request.headers);
    if (!(await this.authorization.allows(userId, 'team.manage')))
      throw new ForbiddenException('Team Admin access is required');
    return userId;
  }
}
