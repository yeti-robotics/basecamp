import { and, eq } from 'drizzle-orm';
import type { Auth } from '../auth.js';
import type { AppDatabase } from '../database/database.service.js';
import { account } from '../database/schema/auth.js';
import type { DiscordAdmissionService } from './discord-admission.service.js';

const MEMBERSHIP_SCOPE = 'guilds.members.read';

export async function verifyLinkedDiscordAdmission(
  database: AppDatabase,
  auth: Auth,
  admission: DiscordAdmissionService,
  userId: string,
  discordId: string,
): Promise<'allowed' | 'denied' | 'unavailable'> {
  try {
    const linkedAccounts = await database
      .select({ id: account.id })
      .from(account)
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
    if (!tokens.accessToken || !tokens.scopes.includes(MEMBERSHIP_SCOPE)) {
      return 'unavailable';
    }

    return await admission.verify(tokens.accessToken, discordId);
  } catch {
    return 'unavailable';
  }
}
