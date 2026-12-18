import type { Integration, Scope } from '@repo/contracts/integrations';

export const integrationTokenPath = '/api/integrations/tokens';

export const integrationScopes: Record<Scope, string> = {
  'members:resolve': 'Resolve member accounts',
  'outreach:read': 'Read outreach records',
  'outreach:import': 'Import outreach credits',
  'outreach:impact': 'Update outreach engagements',
  'outreach:programs:read': 'Read outreach programs',
};

export const integrationAccessDenied = 'Only Team Admins can manage integration tokens.';

export function publicIntegrations(records: Integration[]): Integration[] {
  return records.map((integration) => ({
    id: integration.id,
    name: integration.name,
    scopes: integration.scopes,
    createdAt: integration.createdAt,
    expiresAt: integration.expiresAt,
    revokedAt: integration.revokedAt,
    lastUsedAt: integration.lastUsedAt,
    rotatedAt: integration.rotatedAt,
    lastSuccessAt: integration.lastSuccessAt,
    reportedAt: integration.reportedAt,
    report: integration.report && {
      status: integration.report.status,
      credits: integration.report.credits,
      pending: integration.report.pending,
      warnings: integration.report.warnings,
      message: integration.report.message,
    },
  }));
}
