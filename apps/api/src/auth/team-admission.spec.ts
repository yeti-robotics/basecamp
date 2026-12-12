import { describe, expect, it, vi } from 'vitest';
import type { AppDatabase } from '../database/database.service.js';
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

const invite = { policy: 'invite', discordId: '100000000000000018' } as const;
describe('Team admission', () => {
  it.each([
    ['policy changed', [[{ policy: 'guild' }]]],
    ['identity unlinked', [[invite], []]],
    ['user suspended', [[invite], [{ banned: true }]]],
    ['invitation expired or revoked', [[invite], [{ banned: false }], [], []]],
  ] as const)('does not approve a login after %s', async (_, rows) => {
    const { db, tx } = database(...rows.map((row) => [...row]));
    expect(await confirmLogin(db, 'local', invite)).toBe(false);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('rejects an older OAuth callback after a newer guild denial', async () => {
    const { db, tx } = database([{ policy: 'guild' }], [{ banned: false, guildDenials: 1 }]);
    const grant = { policy: 'guild', discordId: invite.discordId, guildDenials: 0 } as const;
    expect(await confirmLogin(db, 'local', grant)).toBe(false);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('admits a returning invitee across seasons without contacting a guild', async () => {
    const guild = vi.fn();
    const { db } = database([invite], [invite], [{ id: 'local' }]);
    const grant = await teamSeasonAdmission(db, guild)('local');
    await expect(grant.recheck(db)).resolves.toBeUndefined();
    expect(guild).not.toHaveBeenCalled();
  });

  it('rejects a guild grant when the team switches to invitation only before enrollment', async () => {
    const { db } = database([{ policy: 'guild' }], [invite]);
    const grant = await teamSeasonAdmission(db, async () => ({ recheck: async () => {} }))('local');
    await expect(grant.recheck(db)).rejects.toMatchObject({ status: 403 });
  });

  it('fails closed if the installation has no policy', async () => {
    const { db } = database([]);
    await expect(teamSeasonAdmission(db, vi.fn())('local')).rejects.toMatchObject({ status: 503 });
  });
});
