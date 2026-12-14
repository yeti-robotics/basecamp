import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../database/database.service.js';
import { account } from '../database/schema/auth.js';
import type { SeasonAdmission } from '../seasons/ensure-season-membership.js';
import type { LinkedDiscordAdmissionService } from './linked-discord-admission.service.js';

function findLinkedIdentity(database: Pick<AppDatabase, 'select'>, userId: string) {
  return database
    .select({ discordId: account.accountId, guildDenials: account.guildDenials })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'discord')))
    .limit(1);
}

export function discordSeasonAdmission(
  database: Pick<AppDatabase, 'select'>,
  linkedAdmission: Pick<LinkedDiscordAdmissionService, 'verifyLinked'>,
): (userId: string, guildId: string) => ReturnType<SeasonAdmission> {
  return async (userId, guildId) => {
    const [identity] = await findLinkedIdentity(database, userId);
    if (!identity)
      throw new ForbiddenException('A linked Discord identity is required to join the roster');

    const admission = await linkedAdmission.verifyLinked(userId, identity.discordId, guildId);
    if (admission === 'denied') {
      throw new ForbiddenException(
        'Discord server membership is required to join the current roster',
      );
    }
    if (admission !== 'allowed') {
      throw new ServiceUnavailableException(
        'Discord membership could not be verified. Reconnect Discord and grant membership access, then try again',
      );
    }

    return {
      async recheck(tx) {
        const [currentIdentity] = await findLinkedIdentity(tx, userId);
        if (
          currentIdentity?.discordId !== identity.discordId ||
          currentIdentity.guildDenials !== identity.guildDenials
        ) {
          throw new ForbiddenException('A linked Discord identity is required to join the roster');
        }
      },
    };
  };
}
