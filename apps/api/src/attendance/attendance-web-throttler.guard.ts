import { createHash } from 'node:crypto';
import { type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '../access/session.guard.js';

@Injectable()
export class AttendanceWebThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(request: AuthenticatedRequest): Promise<string> {
    if (!request.authUserId) throw new UnauthorizedException();
    return request.authUserId;
  }

  protected override generateKey(_context: ExecutionContext, userId: string, name: string) {
    return createHash('sha256').update(`web-attendance:${name}:${userId}`).digest('hex');
  }
}
