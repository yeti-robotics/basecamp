import { describe, expect, it, vi } from 'vitest';
import type { AppDatabase } from '../database/database.service.js';
import { createDiscordMember } from './discord-attendance.js';
import { confirmLogin, teamSeasonAdmission } from './team-admission.js';

function database(...reads: unknown[][]) {
  const tx = {
    select: () => {
      const query = Object.assign(Promise.resolve(reads.shift()), {
        from: () => query,
        innerJoin: () => query,
        where: () => query,
        limit: () => query,
        for: () => query,
      });
      return query;
    },
    delete: vi.fn(() => ({ where: () => ({ returning: async () => [] }) })),
    insert: vi.fn(() => ({ values: () => ({ onConflictDoNothing: async () => {} }) })),
  };
  const db = { ...tx, transaction: (run: (transaction: typeof tx) => unknown) => run(tx) };
  return { db: db as unknown as AppDatabase, tx };
}

const invite = {
  guildId: '100000000000000001',
  policy: 'invite',
  discordId: '100000000000000018',
} as const;
describe('First Discord attendance', () => {
  const guild = { policy: 'guild', guildId: invite.guildId };
  const actor = { discordId: invite.discordId, name: 'New member', guildId: guild.guildId };

  it.each([null, '100000000000000002'])(
    'rejects a command outside the configured guild (%s)',
    async (guildId) => {
      const { db, tx } = database([guild]);
      await expect(createDiscordMember(db, 'local', { ...actor, guildId })).rejects.toThrow(
        'Guild membership required',
      );
      expect(tx.insert).not.toHaveBeenCalled();
    },
  );

  it('links the Discord identity and records server approval for a matching guild', async () => {
    const { db, tx } = database([guild], [guild], [{ banned: false, guildDenials: 0 }]);
    await createDiscordMember(db, 'local', actor);
    expect(tx.insert).toHaveBeenCalledTimes(3);
  });

  it('requires a live invitation even inside the configured guild under invitation-only admission', async () => {
    const { db } = database([invite], [invite], [{ banned: false }], [], []);
    await expect(createDiscordMember(db, 'local', actor)).rejects.toThrow('Admission denied');
  });
});

describe('Team admission', () => {
  it.each([
    ['policy changed', [[{ policy: 'guild', guildId: '100000000000000001' }]]],
    ['identity unlinked', [[invite], []]],
    ['user suspended', [[invite], [{ banned: true }]]],
    ['invitation expired or revoked', [[invite], [{ banned: false }], [], []]],
  ] as const)('does not approve a login after %s', async (_, rows) => {
    const { db, tx } = database(...rows.map((row) => [...row]));
    expect(await confirmLogin(db, 'local', invite)).toBe(false);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('rejects an older OAuth callback after a newer guild denial', async () => {
    const { db, tx } = database(
      [{ policy: 'guild', guildId: '100000000000000001' }],
      [{ banned: false, guildDenials: 1 }],
    );
    const grant = {
      policy: 'guild',
      discordId: invite.discordId,
      guildId: '100000000000000001',
      guildDenials: 0,
    } as const;
    expect(await confirmLogin(db, 'local', grant)).toBe(false);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('rejects login and season grants checked against a previous server', async () => {
    const saved = { policy: 'guild', guildId: '100000000000000002' } as const;
    const previous = { ...saved, guildId: '100000000000000001' };
    const { db, tx } = database([saved], [previous], [saved]);
    expect(
      await confirmLogin(db, 'local', {
        ...previous,
        discordId: invite.discordId,
        guildDenials: 0,
      }),
    ).toBe(false);
    expect(tx.insert).not.toHaveBeenCalled();
    const grant = await teamSeasonAdmission(db, async () => ({ recheck: async () => {} }))('local');
    await expect(grant.recheck(db)).rejects.toMatchObject({ status: 403 });
  });

  it('admits a returning invitee across seasons without contacting a guild', async () => {
    const guild = vi.fn();
    const { db } = database([invite], [invite], [{ id: 'local' }]);
    const grant = await teamSeasonAdmission(db, guild)('local');
    await expect(grant.recheck(db)).resolves.toBeUndefined();
    expect(guild).not.toHaveBeenCalled();
  });

  it('rejects a guild grant when the team switches to invitation only before enrollment', async () => {
    const { db } = database([{ policy: 'guild', guildId: '100000000000000001' }], [invite]);
    const grant = await teamSeasonAdmission(db, async () => ({ recheck: async () => {} }))('local');
    await expect(grant.recheck(db)).rejects.toMatchObject({ status: 403 });
  });

  it('fails closed if the installation has no policy', async () => {
    const { db } = database([]);
    await expect(teamSeasonAdmission(db, vi.fn())('local')).rejects.toMatchObject({ status: 503 });
  });
});
