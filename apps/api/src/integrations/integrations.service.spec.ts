import { createHash } from 'node:crypto';
import type { DatabaseService } from '../database/database.service.js';
import { integrationAudit, integrations } from '../database/schema/index.js';
import { type Client, IntegrationsService, type Tx } from './integrations.service.js';

const health = { status: 'ok', credits: 8, pending: 1, warnings: 0, message: '' };
const scopes = ['outreach:import'] as const;
const bearer = `Bearer bc_live_${'a'.repeat(43)}`;
const now = new Date('2026-12-18T18:00:00Z');
const client = {
  id: 42,
  name: 'Outreach sync',
  digest: 'stored-digest',
  scopes: [...scopes],
  createdAt: now,
  expiresAt: null,
  rotatedAt: null,
  revokedAt: null,
  lastUsedAt: null,
  lastSuccessAt: null,
  reportedAt: null,
  report: null,
} satisfies Client;

function setup(rows: Client[] = [client]) {
  const list = vi.fn().mockResolvedValue(rows);
  const lock = vi.fn().mockResolvedValue(rows);
  const updateWhere = vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue(rows) });
  const insertionValues = vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue(rows) });
  const updateValues = vi.fn().mockReturnValue({ where: updateWhere });
  const api = {
    insert: vi.fn().mockReturnValue({ values: insertionValues }),
    update: vi.fn().mockReturnValue({ set: updateValues }),
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ for: lock }),
        orderBy: list,
      }),
    }),
  };
  const tx = api as unknown as Tx;
  const transaction = vi.fn((work: (value: Tx) => Promise<unknown>) => work(tx));
  const service = new IntegrationsService({
    db: { ...api, transaction },
  } as unknown as DatabaseService);
  return { service, api, tx, transaction, insertionValues, updateValues, lock };
}

beforeEach(() => vi.useFakeTimers().setSystemTime(now));
afterEach(() => vi.useRealTimers());

it('returns only public integration columns', async () => {
  const { service, api } = setup();
  await service.list();
  const [fields] = api.select.mock.calls[0];
  expect(fields).toHaveProperty('scopes');
  expect(fields).not.toHaveProperty('digest');
});

it('stores only a hash and returns the generated token once', async () => {
  const { service, api, insertionValues } = setup();
  const issued = await service.create('admin-1', { name: ' Outreach sync ', scopes });
  expect(issued).toMatchObject({ id: 42, token: /^bc_live_[A-Za-z0-9_-]{43}$/ });
  expect(api.insert.mock.calls).toEqual([[integrations], [integrationAudit]]);
  expect(insertionValues.mock.calls).toEqual([
    [
      {
        name: 'Outreach sync',
        scopes,
        expiresAt: null,
        digest: createHash('sha256').update(issued.token).digest('hex'),
      },
    ],
    [
      {
        actorId: 'admin-1',
        integrationId: 42,
        action: 'created',
        details: { scopes, expiresAt: null },
      },
    ],
  ]);
});

it.each([
  { name: 'Missing scopes', scopes: [] },
  { name: 'Duplicates', scopes: ['outreach:read', 'outreach:read'] },
  { name: 'Too broad', scopes: ['team:manage'] },
  { name: 'Expired', scopes, expiresAt: now.toISOString() },
])('rejects invalid issuance before opening a transaction: $name', async (input) => {
  const { service, transaction } = setup();
  await expect(service.create('admin-1', input)).rejects.toMatchObject({ status: 400 });
  expect(transaction).not.toHaveBeenCalled();
});

it('replaces the stored digest on rotation and removes it on revocation', async () => {
  const { service, updateValues, insertionValues } = setup();
  const result = await service.change('admin-1', 42, 'rotate');
  expect(result).toMatchObject({ id: 42, token: /^bc_live_/ });
  if (!('token' in result) || !result.token) throw new Error('Expected a replacement token');
  expect(updateValues).toHaveBeenNthCalledWith(1, {
    digest: createHash('sha256').update(result.token).digest('hex'),
    rotatedAt: now,
  });
  await expect(service.change('admin-1', 42, 'revoke')).resolves.toEqual({ ok: true });
  expect(updateValues).toHaveBeenNthCalledWith(2, { digest: null, revokedAt: now });
  expect(insertionValues.mock.calls).toEqual([
    [{ actorId: 'admin-1', integrationId: 42, action: 'rotated' }],
    [{ actorId: 'admin-1', integrationId: 42, action: 'revoked' }],
  ]);
});

it('does not audit an unsuccessful rotation', async () => {
  const { service, insertionValues } = setup([]);
  await expect(service.change('admin-1', 42, 'rotate')).rejects.toMatchObject({ status: 409 });
  expect(insertionValues).not.toHaveBeenCalled();
});

it.each([undefined, 'Basic abc', 'Bearer bc_live_short'])(
  'rejects malformed authorization before lookup (%s)',
  async (header) => {
    const { service, transaction } = setup();
    await expect(service.authenticated(header, null, vi.fn())).rejects.toMatchObject({
      status: 401,
    });
    expect(transaction).not.toHaveBeenCalled();
  },
);

it.each([undefined, { ...client, expiresAt: now }, { ...client, revokedAt: now }])(
  'rejects inactive tokens without recording usage',
  async (row) => {
    const { service, updateValues } = setup(row ? [row] : []);
    const run = vi.fn();
    await expect(service.authenticated(bearer, null, run)).rejects.toMatchObject({ status: 401 });
    expect(updateValues).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  },
);

it('requires scope before recording usage and dispatching the request', async () => {
  const { service, updateValues, lock, tx } = setup();
  const run = vi.fn().mockResolvedValue('saved');
  await expect(service.authenticated(bearer, 'outreach:impact', run)).rejects.toMatchObject({
    status: 403,
  });
  expect(updateValues).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
  await expect(service.authenticated(bearer, 'outreach:import', run)).resolves.toBe('saved');
  expect(lock).toHaveBeenCalledWith('update');
  expect(updateValues).toHaveBeenCalledWith({ lastUsedAt: now });
  expect(run).toHaveBeenCalledWith(tx, client);
});

it('records sanitized reports and keeps the last successful timestamp on failure', async () => {
  const { service, tx, updateValues, insertionValues } = setup();
  await expect(service.report(tx, client, { ...health, credits: -1 })).rejects.toMatchObject({
    status: 400,
  });
  await expect(service.report(tx, client, { ...health, message: bearer })).rejects.toMatchObject({
    status: 400,
  });
  expect(updateValues).not.toHaveBeenCalled();
  await expect(service.report(tx, client, health)).resolves.toEqual({ ok: true });
  const failed = { ...health, status: 'failed', message: 'Public error summary.' };
  await service.report(tx, client, failed);
  expect(updateValues.mock.calls).toEqual([
    [{ report: health, reportedAt: now, lastSuccessAt: now }],
    [{ report: failed, reportedAt: now, lastSuccessAt: undefined }],
  ]);
  expect(insertionValues).toHaveBeenLastCalledWith({
    integrationId: client.id,
    action: 'reported',
    details: failed,
  });
});
