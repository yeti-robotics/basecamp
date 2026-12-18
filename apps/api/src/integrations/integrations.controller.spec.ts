import { GUARDS_METADATA } from '@nestjs/common/constants';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import { ActiveAccountGuard } from '../access/active-account.guard.js';
import { TeamAdminGuard } from '../access/team-admin.guard.js';
import { ImportsController, IntegrationsController } from './integrations.controller.js';
import type { IntegrationsService } from './integrations.service.js';
import { catalog, importEvent, readEvents, resolve } from './outreach-import.js';

vi.mock('./outreach-import.js', () => ({
  catalog: vi.fn(),
  importEvent: vi.fn(),
  readEvents: vi.fn(),
  resolve: vi.fn(),
}));

const admin = { user: { id: 'admin-1' }, session: {} } as UserSession;

it('protects token management and rejects impersonated sessions', () => {
  const list = vi.fn();
  const create = vi.fn();
  const change = vi.fn();
  const controller = new IntegrationsController({
    list,
    create,
    change,
  } as unknown as IntegrationsService);
  const guards = Reflect.getMetadata(GUARDS_METADATA, IntegrationsController);
  expect(guards).toEqual([ActiveAccountGuard, TeamAdminGuard]);
  const impersonated = { ...admin, session: { ...admin.session, impersonatedBy: 'operator-1' } };
  expect(() => controller.list(impersonated)).toThrow('Stop impersonating');
  expect(() => controller.create(impersonated, {})).toThrow('Stop impersonating');
  expect(() => controller.rotate(impersonated, 12)).toThrow('Stop impersonating');
  expect(() => controller.revoke(impersonated, 12)).toThrow('Stop impersonating');
  expect(list).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
  controller.list(admin);
  controller.create(admin, { name: 'Sheet sync' });
  controller.rotate(admin, 12);
  controller.revoke(admin, 12);
  expect(list).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith('admin-1', { name: 'Sheet sync' });
  expect(change.mock.calls).toEqual([
    ['admin-1', 12, 'rotate'],
    ['admin-1', 12, 'revoke'],
  ]);
});

it('authenticates every machine operation with its required scope', () => {
  const tx = {};
  const client = { id: 1 };
  const authenticated = vi.fn((_header, _scope, operation) => operation(tx, client));
  const report = vi.fn();
  const controller = new ImportsController({
    authenticated,
    report,
  } as unknown as IntegrationsService);
  const header = 'Bearer fixture-token';
  controller.catalog(header);
  controller.resolve(header, { discordIds: [] });
  controller.read(header);
  controller.write(header, { externalId: 'event-1' });
  controller.report(header, { status: 'ok' });
  expect(authenticated.mock.calls.map(([value, scope]) => [value, scope])).toEqual([
    [header, 'outreach:programs:read'],
    [header, 'members:resolve'],
    [header, 'outreach:read'],
    [header, 'outreach:import'],
    [header, null],
  ]);
  expect(catalog).toHaveBeenCalledWith(tx, client);
  expect(resolve).toHaveBeenCalledWith(tx, { discordIds: [] });
  expect(readEvents).toHaveBeenCalledWith(tx, client);
  expect(importEvent).toHaveBeenCalledWith(tx, client, { externalId: 'event-1' });
  expect(report).toHaveBeenCalledWith(tx, client, { status: 'ok' });
});
