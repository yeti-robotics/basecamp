import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { SessionValidationService } from './session-validation.service.js';

export interface AuthenticatedRequest extends Request {
  authUserId?: string;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionValidationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    delete request.authUserId;
    const { userId } = await this.sessions.requireSession(request.headers);
    request.authUserId = userId;
    return true;
  }
}
