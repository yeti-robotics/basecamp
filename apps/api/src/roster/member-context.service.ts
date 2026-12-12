import type { IncomingHttpHeaders } from 'node:http';
import { Injectable } from '@nestjs/common';
import { SessionValidationService } from '../access/session-validation.service.js';
import { RosterService } from './roster.service.js';

@Injectable()
export class MemberContextService {
  constructor(
    private readonly sessions: SessionValidationService,
    private readonly roster: RosterService,
  ) {}

  async authenticateAndEnsureMembership(headers: IncomingHttpHeaders): Promise<string> {
    const { userId, impersonatedBy } = await this.sessions.requireSession(headers);
    if (!impersonatedBy) {
      await this.roster.ensureCurrentMembership(userId, new Date());
    }
    return userId;
  }
}
