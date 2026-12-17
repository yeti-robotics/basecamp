import { describe, expect, it, vi } from 'vitest';
import { AdmissionService } from './admission.service.js';

const actor = { userId: 'admin', sessionId: 'session' };
const discordId = '100000000000000018';

function setup(queries: unknown[][]) {
  const tx = {
    execute: vi.fn(),
    select: vi.fn(() => {
      const rows = queries.shift();
      const query = Object.assign(Promise.resolve(rows), {
        from: () => query,
        where: () => query,
        innerJoin: () => query,
        for: () => query,
        limit: () => query,
      });
      return query;
    }),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const db = { transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(tx)), select: tx.select };
  const admission = { verifyLinked: vi.fn().mockResolvedValue('allowed') };
  const oauth = { status: vi.fn(), stage: vi.fn() };
  const service = new AdmissionService(
    { db } as never,
    { assertTeamAdmin: vi.fn() } as never,
    admission as never,
    oauth as never,
  );
  return { service, db, tx, admission, oauth };
}

describe('AdmissionService', () => {
  it.each([
    ['denied', 403],
    ['unavailable', 503],
  ] as const)('keeps invitation access when guild verification is %s', async (result, status) => {
    const { service, db, admission } = setup([
      [{ policy: 'invite', guildId: '100000000000000001' }],
      [{ discordId }],
    ]);
    admission.verifyLinked.mockResolvedValue(result);
    await expect(service.setPolicy(actor, 'guild')).rejects.toMatchObject({ status });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('keeps the existing policy if the Discord link changes during verification', async () => {
    const { service, tx } = setup([
      [{ policy: 'invite', guildId: '100000000000000001' }],
      [{ discordId }],
      [{ guildId: '100000000000000001', policy: 'invite' }],
      [{ id: 'linked' }],
      [{ discordId: '100000000000000017' }],
    ]);
    await expect(service.setPolicy(actor, 'guild')).rejects.toMatchObject({ status: 403 });
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it('verifies the proposed server and replaces guild evidence and other sessions only', async () => {
    const guildId = '100000000000000002';
    const { service, tx, admission } = setup([
      [{ discordId }],
      [{ policy: 'guild', guildId: '100000000000000001' }],
      [{ id: 'linked' }],
      [{ discordId }],
    ]);
    const where = vi.fn();
    tx.update.mockReturnValue({ set: () => ({ where }) });
    tx.delete.mockReturnValue({ where });
    const values = vi.fn();
    tx.insert.mockReturnValue({ values });
    await expect(service.setServer(actor, guildId)).resolves.toEqual({
      policy: 'guild',
      guildId,
      invitations: [],
    });
    expect(admission.verifyLinked).toHaveBeenCalledWith(actor.userId, discordId, guildId);
    expect(tx.delete).toHaveBeenCalledTimes(2);
    expect(values).toHaveBeenCalledWith({ userId: actor.userId, policy: 'guild' });
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'discord_server_changed', after: { guildId } }),
    );
  });

  it('rechecks the live session before staging credentials', async () => {
    const { service, oauth } = setup([[{ guildId: discordId, policy: 'guild' }], []]);
    await expect(
      service.stageOAuth(actor, { clientId: discordId, clientSecret: 'fixture' }),
    ).rejects.toMatchObject({ status: 401 });
    expect(oauth.stage).not.toHaveBeenCalled();
  });

  it('withholds pending invitations when the session was revoked while waiting', async () => {
    const { service } = setup([[{ guildId: '100000000000000001', policy: 'invite' }], []]);
    await expect(service.status(actor)).rejects.toMatchObject({ status: 401 });
  });

  it('prevents an admin whose session was just revoked from approving themselves', async () => {
    const { service, tx } = setup([[{ guildId: '100000000000000001', policy: 'guild' }], []]);
    await expect(service.setPolicy(actor, 'invite')).rejects.toMatchObject({ status: 401 });
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('does not issue a pending invitation for an already approved identity', async () => {
    const { service, tx } = setup([
      [{ guildId: '100000000000000001', policy: 'invite' }],
      [{ id: 'linked' }],
      [{ userId: 'approved' }],
    ]);
    await expect(service.invite(actor, discordId)).rejects.toMatchObject({ status: 409 });
    expect(tx.insert).not.toHaveBeenCalled();
  });
});
