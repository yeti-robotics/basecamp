import { Injectable } from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { RosterService } from './roster.service.js';

@Injectable()
export class MemberContextService {
  constructor(private readonly roster: RosterService) {}

  async ensureMembership({ user, session }: UserSession): Promise<string> {
    if (!('impersonatedBy' in session && session.impersonatedBy)) {
      await this.roster.ensureCurrentMembership(user.id, new Date());
    }
    return user.id;
  }
}
