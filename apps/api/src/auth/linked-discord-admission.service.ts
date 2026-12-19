import { Inject, Injectable } from '@nestjs/common';
import type { createAuth } from '../auth.js';
import { DatabaseService } from '../database/database.service.js';
import { AUTH, DISCORD_ADMISSION } from './auth.module.js';
import type { DiscordAdmissionService } from './discord-admission.service.js';
import { verifyLinkedDiscordAdmission } from './linked-discord-admission.js';

@Injectable()
export class LinkedDiscordAdmissionService {
  constructor(
    private readonly database: DatabaseService,
    @Inject(AUTH) private readonly auth: ReturnType<typeof createAuth>,
    @Inject(DISCORD_ADMISSION) private readonly admission: DiscordAdmissionService,
  ) {}

  async verifyLinked(
    userId: string,
    discordId: string,
    guildId?: string,
  ): Promise<'allowed' | 'denied' | 'unavailable'> {
    return verifyLinkedDiscordAdmission(
      this.database.db,
      this.auth,
      this.admission,
      userId,
      discordId,
      guildId,
    );
  }
}
