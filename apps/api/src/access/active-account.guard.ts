import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import type { Request } from 'express';
import { AccessService } from './access.service.js';

export interface AuthenticatedRequest extends Request {
  session?: UserSession | null;
}

export function requireActorId(request: AuthenticatedRequest): string {
  const id = request.session?.user?.id;
  if (!id) throw new UnauthorizedException();
  return id;
}

// The integration's global AuthGuard has already resolved the Better Auth session.
@Injectable()
export class ActiveAccountGuard implements CanActivate {
  constructor(private readonly access: AccessService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const userId = requireActorId(context.switchToHttp().getRequest());
    if (await this.access.isSuspended(userId)) throw new UnauthorizedException();
    return true;
  }
}
