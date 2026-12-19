import { and, eq } from 'drizzle-orm';
import type { Auth } from '../auth.js';
import type { AppDatabase } from '../database/database.service.js';
import { admissionSettings } from '../database/schema/admission.js';
import { account } from '../database/schema/auth.js';
import type { DiscordAdmissionService } from './discord-admission.service.js';

export async function verifyLinkedDiscordAdmission(
  database: AppDatabase,
  auth: Auth,
  admission: DiscordAdmissionService,
  userId: string,
  discordId: string,
  guildId?: string,
): Promise<'allowed' | 'denied' | 'unavailable'> {
  try {
    const linkedAccounts = await database
      .select({ id: account.id, guildId: admissionSettings.guildId })
      .from(account)
      .innerJoin(admissionSettings, eq(admissionSettings.id, 1))
      .where(
        and(
          eq(account.userId, userId),
          eq(account.providerId, 'discord'),
          eq(account.accountId, discordId),
        ),
      )
      .limit(1);
    const linkedAccount = linkedAccounts[0];
    if (!linkedAccount) return 'unavailable';

    const tokens = await auth.api.getAccessToken({
      body: { accountId: linkedAccount.id, userId },
    });
    if (!tokens.accessToken) return 'unavailable';

    // Better Auth refreshes tokens on sign-in but leaves legacy account scopes unchanged.
    // Discord must confirm this token's membership and the exact linked identity.
    return await admission.verify(tokens.accessToken, discordId, guildId ?? linkedAccount.guildId);
  } catch {
    return 'unavailable';
  }
}
