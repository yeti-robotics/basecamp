import { randomUUID } from 'node:crypto';
import type { AppDatabase } from '../database/database.service.js';
import { account, user } from '../database/schema/auth.js';
import { confirmLogin, type LoginGrant, readAdmissionSettings } from './team-admission.js';

export type DiscordActor = {
  discordId: string;
  name: string;
  guildId: string | null;
};

export async function createDiscordMember(
  tx: Pick<AppDatabase, 'select' | 'insert' | 'delete'>,
  userId: string,
  actor: DiscordActor,
) {
  const { discordId, name } = actor;
  if (!/^\d{17,20}$/.test(discordId)) throw new Error('Invalid Discord identity');
  const { policy, guildId } = await readAdmissionSettings(tx, 'share');
  if (policy === 'guild' && actor.guildId !== guildId) throw new Error('Guild membership required');

  await tx.insert(user).values({
    id: userId,
    name,
    email: `discord-${discordId}@users.invalid`,
    role: 'user',
  });
  await tx.insert(account).values({
    id: randomUUID(),
    userId,
    providerId: 'discord',
    accountId: discordId,
  });
  const grant: LoginGrant =
    policy === 'guild' ? { policy, guildId, discordId, guildDenials: 0 } : { policy, discordId };
  // The caller rolls back both identity rows if the invitation expired or was revoked.
  if (!(await confirmLogin(tx, userId, grant))) throw new Error('Admission denied');
}
