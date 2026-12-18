import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Integration, Scope, SyncReport } from '@repo/contracts/integrations';
import { and, desc, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type AppDatabase, DatabaseService } from '../database/database.service.js';
import { integrationAudit, integrations as tokens } from '../database/schema/index.js';
export type Tx = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];
export type Client = typeof tokens.$inferSelect;
const scope = z.enum([
  'members:resolve',
  'outreach:read',
  'outreach:import',
  'outreach:impact',
  'outreach:programs:read',
] satisfies Scope[]);
const create = z.strictObject({
  name: z.string().trim().min(1).max(80),
  scopes: z
    .array(scope)
    .min(1)
    .max(scope.options.length)
    .refine((s) => new Set(s).size === s.length),
  expiresAt: z.iso.datetime({ offset: true }).nullish(),
});
const count = z.int().nonnegative().max(2147483647);
const report = z.strictObject({
  status: z.enum(['ok', 'warning', 'failed']),
  credits: count,
  pending: count,
  warnings: count,
  message: z.string().trim().max(500),
});
function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
function issue() {
  return `bc_live_${randomBytes(32).toString('base64url')}`;
}
export function requireScope(client: Client, permission: Scope) {
  if (!client.scopes.includes(permission))
    throw new ForbiddenException(`Missing integration scope: ${permission}`);
}

@Injectable()
export class IntegrationsService {
  constructor(private readonly database: DatabaseService) {}
  list(): Promise<Integration<Date>[]> {
    const { digest: _secret, ...safe } = getTableColumns(tokens);
    return this.database.db.select(safe).from(tokens).orderBy(desc(tokens.id));
  }
  async create(actorId: string, body: unknown) {
    const input = create.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Check the integration name, scopes and expiration');
    const { name, scopes } = input.data;
    const expiresAt = input.data.expiresAt ? new Date(input.data.expiresAt) : null;
    if (expiresAt && expiresAt <= new Date())
      throw new BadRequestException('Expiration must be in the future');
    const token = issue();
    return this.database.db.transaction(async (tx) => {
      const [client] = await tx
        .insert(tokens)
        .values({ name, scopes, expiresAt, digest: digest(token) })
        .returning({ id: tokens.id });
      await tx.insert(integrationAudit).values({
        actorId,
        integrationId: client.id,
        action: 'created',
        details: { scopes, expiresAt },
      });
      return { id: client.id, token };
    });
  }
  change(actorId: string, id: number, action: 'rotate' | 'revoke') {
    return this.database.db.transaction(async (tx) => {
      const token = action === 'rotate' ? issue() : null;
      const now = new Date();
      const [client] = await tx
        .update(tokens)
        .set(token ? { digest: digest(token), rotatedAt: now } : { digest: null, revokedAt: now })
        .where(
          and(
            eq(tokens.id, id),
            isNull(tokens.revokedAt),
            token ? sql`(${tokens.expiresAt} IS NULL OR ${tokens.expiresAt}>now())` : undefined,
          ),
        )
        .returning({ id: tokens.id });
      if (!client) throw new ConflictException('Integration is unavailable or inactive');
      await tx
        .insert(integrationAudit)
        .values({ actorId, integrationId: id, action: token ? 'rotated' : 'revoked' });
      return token ? { id, token } : { ok: true };
    });
  }
  async authenticated<T>(
    header: string | undefined,
    scope: Scope | null,
    operation: (tx: Tx, client: Client) => Promise<T>,
  ) {
    const match = /^Bearer (bc_live_[A-Za-z0-9_-]{43})$/.exec(header ?? '');
    if (!match) throw new UnauthorizedException();
    return this.database.db.transaction(async (tx) => {
      const [client] = await tx
        .select()
        .from(tokens)
        .where(eq(tokens.digest, digest(match[1])))
        .for('update');
      if (!client || client.revokedAt || (client.expiresAt && client.expiresAt <= new Date()))
        throw new UnauthorizedException();
      if (scope) requireScope(client, scope);
      await tx.update(tokens).set({ lastUsedAt: new Date() }).where(eq(tokens.id, client.id));
      return operation(tx, client);
    });
  }
  async report(tx: Tx, client: Client, body: unknown) {
    const parsed = report.safeParse(body);
    if (!parsed.success || parsed.data.message.includes('bc_live_'))
      throw new BadRequestException('Invalid sync report');
    const data: SyncReport = parsed.data;
    const now = new Date();
    await tx
      .update(tokens)
      .set({
        report: data,
        reportedAt: now,
        lastSuccessAt: data.status === 'failed' ? undefined : now,
      })
      .where(eq(tokens.id, client.id));
    await tx
      .insert(integrationAudit)
      .values({ integrationId: client.id, action: 'reported', details: data });
    return { ok: true };
  }
}
