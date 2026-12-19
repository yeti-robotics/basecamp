import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { SeasonAuthorizationService } from '../seasons/season-authorization.service.js';
import { requireActorId } from './active-account.guard.js';

@Injectable()
export class TeamAdminGuard implements CanActivate {
  constructor(private readonly authorization: SeasonAuthorizationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const userId = requireActorId(context.switchToHttp().getRequest());
    if (!(await this.authorization.allows(userId, 'team.manage'))) {
      throw new ForbiddenException('Team Admin access is required');
    }
    return true;
  }
}
