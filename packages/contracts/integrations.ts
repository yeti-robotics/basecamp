export type Scope =
  | 'members:resolve'
  | 'outreach:read'
  | 'outreach:import'
  | 'outreach:impact'
  | 'outreach:programs:read';
export type SyncReport = {
  status: 'ok' | 'warning' | 'failed';
  credits: number;
  pending: number;
  warnings: number;
  message: string;
};
export type Integration<Time = string> = {
  id: number;
  name: string;
  scopes: Scope[];
  createdAt: Time;
  expiresAt: Time | null;
  revokedAt: Time | null;
  lastUsedAt: Time | null;
  rotatedAt: Time | null;
  lastSuccessAt: Time | null;
  reportedAt: Time | null;
  report: SyncReport | null;
};
export type ImportCredit = { discordId: string; seconds: number; sourceIds: string[] };
export type ImportedEvent = {
  externalId: string;
  day: string;
  name: string;
  category: string;
  programId: number | null;
  engagements?: number | null;
  credits: ImportCredit[];
};
