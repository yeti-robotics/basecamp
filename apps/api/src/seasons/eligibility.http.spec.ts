import { Test } from '@nestjs/testing';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import request from 'supertest';
import { afterAll, beforeAll, describe, it, vi } from 'vitest';
import { AccessService } from '../access/access.service.js';
import { AUTH } from '../auth/auth.module.js';
import { DatabaseService } from '../database/database.service.js';
import { defaultRules } from './requirements.js';
import { SeasonAuthorizationService } from './season-authorization.service.js';
import { SeasonsModule } from './seasons.module.js';

describe('competition eligibility administration', () => {
  let app: Awaited<ReturnType<typeof createApp>>;

  async function createApp() {
    const auth = {
      options: {},
      api: {
        getSession: async ({ headers }: { headers: Headers }) => ({
          user: { id: headers.get('cookie') },
          session: {},
        }),
      },
    };
    const transaction = {
      execute: vi.fn(),
      select: () => ({
        from: () => ({
          limit: async () => [{ timeZone: 'America/New_York' }],
          where: () => ({ limit: async () => [{ id: 1 }] }),
          innerJoin: () => ({ where: async () => defaultRules }),
        }),
      }),
    };
    const module = await Test.createTestingModule({
      imports: [SeasonsModule, AuthModule.forRoot({ auth, disableControllers: true })],
    })
      .overrideProvider(AUTH)
      .useValue(auth)
      .overrideProvider(DatabaseService)
      .useValue({
        db: { transaction: (run: (tx: typeof transaction) => unknown) => run(transaction) },
      })
      .overrideProvider(AccessService)
      .useValue({ isSuspended: async () => false, assertTeamAdmin: vi.fn() })
      .overrideProvider(SeasonAuthorizationService)
      .useValue({
        allows: async (id: string, permission: string) =>
          permission !== 'team.manage' || id === 'session=admin',
      })
      .compile();
    return module.createNestApplication().init();
  }

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('keeps eligibility and its settings private even from mentors with roster access', async () => {
    const api = request(app.getHttpServer());
    for (const route of ['rules', 'roster']) {
      await api.get(`/api/eligibility/${route}`).set('Cookie', 'session=mentor').expect(403);
    }
    for (const route of ['rules', 'override']) {
      await api
        .put(`/api/eligibility/${route}`)
        .set('Cookie', 'session=mentor')
        .send({})
        .expect(403);
    }
  });

  it('rejects a duplicate audience, invalid percentage or partial replacement', async () => {
    const save = (rules: unknown[]) =>
      request(app.getHttpServer())
        .put('/api/eligibility/rules')
        .set('Cookie', 'session=admin')
        .send({ seasonId: 1, originalRules: defaultRules, rules });
    await save(defaultRules.slice(1)).expect(400);
    await save([...defaultRules.slice(1), defaultRules[1]]).expect(400);
    await save(
      defaultRules.map((rule) => (rule.audience === 'member' ? { ...rule, threshold: 101 } : rule)),
    ).expect(400);
  });

  it('rejects stale snapshots before a second admin can undo a changed minimum or toggle', async () => {
    for (const change of [{ threshold: 45 }, { enabled: false }]) {
      const originalRules = defaultRules.map((rule) =>
        rule.audience === 'rookie' ? { ...rule, ...change } : rule,
      );
      await request(app.getHttpServer())
        .put('/api/eligibility/rules')
        .set('Cookie', 'session=admin')
        .send({ seasonId: 1, originalRules, rules: originalRules })
        .expect(409);
    }
  });

  it('requires a reason even to revert to calculated eligibility', async () => {
    await request(app.getHttpServer())
      .put('/api/eligibility/override')
      .set('Cookie', 'session=admin')
      .send({ seasonId: 1, userId: 'rookie', eligible: null, reason: '   ' })
      .expect(400);
  });
});
