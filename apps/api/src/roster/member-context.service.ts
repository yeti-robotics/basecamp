import { Injectable } from '@nestjs/common';
import type { SessionActor } from '../access/authenticated-actor.decorator.js';
import { RosterService } from './roster.service.js';

@Injectable()
export class MemberContextService {
  constructor(private readonly roster: RosterService) {}

  async ensureMembership({ userId, impersonatedBy }: SessionActor): Promise<string> {
    if (!impersonatedBy) {
      await this.roster.ensureCurrentMembership(userId, new Date());
    }
    return userId;
  }
}
