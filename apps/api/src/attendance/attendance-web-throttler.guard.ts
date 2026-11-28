import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '../access/session.guard.js';

@Injectable()
export class AttendanceWebThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(request: AuthenticatedRequest): Promise<string> {
    if (!request.authUserId) throw new UnauthorizedException();
    return request.authUserId;
  }
}
