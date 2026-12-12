import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { AUTH } from '../auth/auth.module.js';
import type { Auth } from '../auth.js';
import { AccessService } from './access.service.js';

export interface SessionActor {
  userId: string;
  impersonatedBy: string | null;
}

export interface AuthenticatedRequest extends Request {
  actor?: SessionActor;
}

export function requireActor(request: AuthenticatedRequest): SessionActor {
  if (!request.actor?.userId) throw new UnauthorizedException();
  return request.actor;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    delete request.actor;
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session?.user.id || (await this.access.isSuspended(session.user.id))) {
      throw new UnauthorizedException();
    }
    request.actor = {
      userId: session.user.id,
      impersonatedBy:
        'impersonatedBy' in session.session && typeof session.session.impersonatedBy === 'string'
          ? session.session.impersonatedBy
          : null,
    };
    return true;
  }
}
