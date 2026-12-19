export interface GoogleStatus {
  email: string | null;
  spreadsheetUrl: string | null;
  enabled: boolean;
  lastSuccessAt: string | null;
  recordCount: number | null;
  error: string | null;
  syncing: boolean;
  seasons: { id: number; name: string; current: boolean }[];
}
