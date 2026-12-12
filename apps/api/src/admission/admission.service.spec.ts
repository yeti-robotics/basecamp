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
  const service = new AdmissionService(
    { db } as never,
    { assertTeamAdmin: vi.fn() } as never,
    admission as never,
  );
  return { service, db, tx, admission };
}

describe('AdmissionService', () => {
  it.each([
    ['denied', 403],
    ['unavailable', 503],
  ] as const)('keeps invitation access when guild verification is %s', async (result, status) => {
    const { service, db, admission } = setup([[{ discordId }]]);
    admission.verifyLinked.mockResolvedValue(result);
    await expect(service.setPolicy(actor, 'guild')).rejects.toMatchObject({ status });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('keeps the existing policy if the Discord link changes during verification', async () => {
    const { service, tx } = setup([
      [{ discordId }],
      [{ policy: 'invite' }],
      [{ id: 'linked' }],
      [{ discordId: '100000000000000017' }],
    ]);
    await expect(service.setPolicy(actor, 'guild')).rejects.toMatchObject({ status: 403 });
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it('withholds pending invitations when the session was revoked while waiting', async () => {
    const { service } = setup([[{ policy: 'invite' }], []]);
    await expect(service.status(actor)).rejects.toMatchObject({ status: 401 });
  });

  it('prevents an admin whose session was just revoked from approving themselves', async () => {
    const { service, tx } = setup([[{ policy: 'guild' }], []]);
    await expect(service.setPolicy(actor, 'invite')).rejects.toMatchObject({ status: 401 });
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('does not issue a pending invitation for an already approved identity', async () => {
    const { service, tx } = setup([
      [{ policy: 'invite' }],
      [{ id: 'linked' }],
      [{ userId: 'approved' }],
    ]);
    await expect(service.invite(actor, discordId)).rejects.toMatchObject({ status: 409 });
    expect(tx.insert).not.toHaveBeenCalled();
  });
});
