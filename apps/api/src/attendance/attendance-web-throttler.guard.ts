import { createHash } from 'node:crypto';
import { type ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { type AuthenticatedRequest, requireActorId } from '../access/active-account.guard.js';

@Injectable()
export class AttendanceWebThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(request: AuthenticatedRequest): Promise<string> {
    return requireActorId(request);
  }

  protected override generateKey(_context: ExecutionContext, userId: string, name: string) {
    return createHash('sha256').update(`web-attendance:${name}:${userId}`).digest('hex');
  }
}
