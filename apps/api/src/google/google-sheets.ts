import { createPrivateKey, randomInt, randomUUID, sign } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const SEASON_KEY = 'basecamp.attendance.season';
const STAGE_KEY = 'basecamp.attendance.stage';
const COLUMN_COUNT = 7;
const LEGACY_COLUMN_COUNT = 12;
const MAX_BATCH_BYTES = 1_500_000;
const REQUEST_TIMEOUT_MS = 25_000;
const STALE_STAGE_MS = 24 * 60 * 60 * 1_000;
const WRITE_WINDOW_MS = 60_000;
// Sheets allows 60 writes per user per minute. Leave room for connection tests
// and activity outside this publisher.
const WRITES_PER_WINDOW = 50;
const writeTimes: number[] = [];

const sheetList = z.object({
  sheets: z.array(
    z.object({
      properties: z.object({
        sheetId: z.number().int().nonnegative(),
        title: z.string(),
        hidden: z.boolean().optional(),
        sheetType: z.string().optional(),
        gridProperties: z
          .object({
            rowCount: z.number().int().positive(),
            columnCount: z.number().int().positive(),
          })
          .optional(),
      }),
      developerMetadata: z
        .array(
          z.object({
            metadataKey: z.string(),
            metadataValue: z.string().optional(),
            visibility: z.string().optional(),
          }),
        )
        .default([]),
    }),
  ),
});

export type GoogleCredentials = { client_email: string; private_key: string };
type Cell = string | number | boolean | null;
type Season = { id: number; name: string; rows: Cell[][] };
type Sheet = z.infer<typeof sheetList>['sheets'][number];
type SheetRequest = Record<string, object>;
type Tab = { sheetId: number; title: string };
type Destination = { season: Season; existing?: Sheet; stage: Tab };

export class GoogleSheetsError extends Error {}

class GoogleQuotaError extends GoogleSheetsError {
  constructor(readonly retryAfter: number) {
    super('Google Sheets is temporarily unavailable. Try again.');
  }
}

async function reserveWrite() {
  for (;;) {
    const now = performance.now();
    while (writeTimes.length && now - writeTimes[0] >= WRITE_WINDOW_MS) writeTimes.shift();
    if (writeTimes.length < WRITES_PER_WINDOW) {
      writeTimes.push(now);
      return;
    }
    await delay(Math.ceil(writeTimes[0] + WRITE_WINDOW_MS - now));
  }
}

export function parseCredentials(input: unknown): GoogleCredentials {
  const error = new GoogleSheetsError('Upload a valid Google service account JSON key.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw error;
  const { client_email, private_key, type } = input as Record<string, unknown>;
  if (
    (type !== undefined && type !== 'service_account') ||
    typeof client_email !== 'string' ||
    client_email.length > 254 ||
    !/^[a-z0-9][a-z0-9._+-]*@[a-z0-9.-]+\.gserviceaccount\.com$/i.test(client_email) ||
    typeof private_key !== 'string' ||
    private_key.length > 16_384 ||
    !/^-----BEGIN PRIVATE KEY-----\r?\n[\s\S]+\r?\n-----END PRIVATE KEY-----\s*$/.test(private_key)
  ) {
    throw error;
  }
  try {
    if (createPrivateKey(private_key).asymmetricKeyType !== 'rsa') throw error;
  } catch {
    throw error;
  }
  return { client_email, private_key };
}

async function request(url: string, init: RequestInit): Promise<Response> {
  const isToken = url === TOKEN_URL;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new GoogleSheetsError('Could not reach Google. Try again.');
  }
  if (response.ok) return response;

  // Provider error bodies can contain credentials, workbook details, or cell values.
  await response.body?.cancel().catch(() => {});
  if (response.status === 429) {
    const seconds = Number(response.headers.get('retry-after'));
    const retryAfter = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 60) * 1_000 : 0;
    throw new GoogleQuotaError(retryAfter);
  }
  if (response.status >= 500) {
    throw new GoogleSheetsError('Google Sheets is temporarily unavailable. Try again.');
  }
  if (isToken || response.status === 401) {
    throw new GoogleSheetsError(
      'Google rejected the service account key. Check or replace the key.',
    );
  }
  if (response.status === 403 || response.status === 404) {
    throw new GoogleSheetsError(
      'Check the spreadsheet URL, enable the Google Sheets API, and share the spreadsheet with the service account as Editor.',
    );
  }
  throw new GoogleSheetsError(
    'Google Sheets rejected the update. Check the spreadsheet and its available space.',
  );
}

async function json(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new GoogleSheetsError('Google returned an unexpected response. Try again.');
  }
}

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function createMetadata(sheetId: number, metadataKey: string, metadataValue: string): SheetRequest {
  return {
    createDeveloperMetadata: {
      developerMetadata: {
        location: { sheetId },
        metadataKey,
        metadataValue,
        visibility: 'PROJECT',
      },
    },
  };
}

function stageTitle(sheetId: number) {
  return `__Basecamp stage ${sheetId}`;
}

function allocateTab(ids: Set<number>, titles: Set<string>): Tab {
  for (let attempt = 0; attempt < 100; attempt++) {
    const sheetId = randomInt(1, 2 ** 31);
    const title = stageTitle(sheetId);
    if (ids.has(sheetId) || titles.has(title.toLowerCase())) continue;
    ids.add(sheetId);
    titles.add(title.toLowerCase());
    return { sheetId, title };
  }
  throw new GoogleSheetsError('Could not reserve a temporary sheet. Try again.');
}

function addSheet(tab: Tab, rowCount: number): SheetRequest {
  return {
    addSheet: {
      properties: {
        ...tab,
        hidden: true,
        gridProperties: { rowCount, columnCount: COLUMN_COUNT },
      },
    },
  };
}

function projectMetadata(sheet: Sheet, key: string) {
  return sheet.developerMetadata.filter(
    (metadata) => metadata.metadataKey === key && metadata.visibility === 'PROJECT',
  );
}

function stageRun(sheet: Sheet) {
  if (sheet.properties.hidden && sheet.properties.title === stageTitle(sheet.properties.sheetId)) {
    return projectMetadata(sheet, STAGE_KEY)[0]?.metadataValue;
  }
}

function plan(sheets: Sheet[], seasons: Season[]): Destination[] {
  const byTitle = new Map(sheets.map((sheet) => [sheet.properties.title.toLowerCase(), sheet]));
  const ids = new Set(sheets.map((sheet) => sheet.properties.sheetId));
  const titles = new Set([
    ...byTitle.keys(),
    ...seasons.map((season) => season.name.toLowerCase()),
  ]);
  const seasonIds = new Set<number>();
  const seasonTitles = new Set<string>();
  return seasons.map((season) => {
    const title = season.name.toLowerCase();
    if (
      !Number.isSafeInteger(season.id) ||
      season.id < 1 ||
      seasonIds.has(season.id) ||
      seasonTitles.has(title) ||
      !season.name.trim() ||
      season.name.length > 100 ||
      /[[\]:*?/\\]/.test(season.name)
    ) {
      throw new GoogleSheetsError('Each exported season needs a unique, valid sheet name.');
    }
    seasonIds.add(season.id);
    seasonTitles.add(title);
    const marked = sheets.filter((sheet) =>
      projectMetadata(sheet, SEASON_KEY).some(
        (marker) => marker.metadataValue === String(season.id),
      ),
    );
    const existing = marked[0];
    if (
      marked.length > 1 ||
      (existing &&
        (!existing.properties.gridProperties ||
          (existing.properties.sheetType !== undefined &&
            existing.properties.sheetType !== 'GRID') ||
          projectMetadata(existing, SEASON_KEY).length !== 1))
    ) {
      throw new GoogleSheetsError('Google Sheets contains conflicting attendance tab metadata.');
    }
    if (byTitle.has(title) && byTitle.get(title) !== existing) {
      throw new GoogleSheetsError(
        'A season sheet name is already in use. Rename the conflicting tab and try again.',
      );
    }
    if (
      !season.rows.length ||
      season.rows.some(
        (row) =>
          row.length !== COLUMN_COUNT ||
          row.some(
            (cell) =>
              (typeof cell === 'number' && !Number.isFinite(cell)) ||
              (typeof cell === 'string' && cell.length > 50_000),
          ),
      )
    ) {
      throw new GoogleSheetsError(
        'Attendance contains values outside the Google Sheets export limits.',
      );
    }
    return { season, existing, stage: allocateTab(ids, titles) };
  });
}

function value(cell: Cell) {
  if (typeof cell === 'string') return { userEnteredValue: { stringValue: cell } };
  if (typeof cell === 'number') return { userEnteredValue: { numberValue: cell } };
  if (typeof cell === 'boolean') return { userEnteredValue: { boolValue: cell } };
  return {};
}

const numberFormats = [
  { startColumnIndex: 2, endColumnIndex: 3, type: 'DATE', pattern: 'yyyy-mm-dd' },
  { startColumnIndex: 3, endColumnIndex: 5, type: 'TIME', pattern: 'hh:mm:ss' },
];

function commit({ season, existing, stage }: Destination, run: string): SheetRequest[] {
  const { sheetId } = stage;
  if (!existing) {
    return [
      {
        updateSheetProperties: {
          properties: { sheetId, title: season.name, hidden: false },
          fields: 'title,hidden',
        },
      },
      {
        deleteDeveloperMetadata: {
          dataFilter: {
            developerMetadataLookup: {
              metadataKey: STAGE_KEY,
              metadataValue: run,
              metadataLocation: { sheetId },
              locationMatchingStrategy: 'EXACT_LOCATION',
              visibility: 'PROJECT',
            },
          },
        },
      },
      createMetadata(sheetId, SEASON_KEY, String(season.id)),
    ];
  }

  const target = existing.properties;
  const grid = target.gridProperties!;
  const requests: SheetRequest[] = [];
  if (season.name !== target.title) {
    requests.push({
      updateSheetProperties: {
        properties: { sheetId: target.sheetId, title: season.name },
        fields: 'title',
      },
    });
  }
  if (season.rows.length > grid.rowCount) {
    requests.push({
      appendDimension: {
        sheetId: target.sheetId,
        dimension: 'ROWS',
        length: season.rows.length - grid.rowCount,
      },
    });
  }
  if (COLUMN_COUNT > grid.columnCount) {
    requests.push({
      appendDimension: {
        sheetId: target.sheetId,
        dimension: 'COLUMNS',
        length: COLUMN_COUNT - grid.columnCount,
      },
    });
  }
  const range = {
    startRowIndex: 0,
    endRowIndex: season.rows.length,
    startColumnIndex: 0,
    endColumnIndex: COLUMN_COUNT,
  };
  requests.push(
    {
      updateCells: {
        range: {
          ...range,
          sheetId: target.sheetId,
          endRowIndex: Math.max(grid.rowCount, season.rows.length),
          // Erase columns H–L left by the previous export without deleting referenced columns.
          endColumnIndex: Math.max(COLUMN_COUNT, Math.min(grid.columnCount, LEGACY_COLUMN_COUNT)),
        },
        rows: [],
        fields: 'userEnteredValue,userEnteredFormat',
      },
    },
    {
      copyPaste: {
        source: { ...range, sheetId },
        destination: { ...range, sheetId: target.sheetId },
        pasteType: 'PASTE_NORMAL',
        pasteOrientation: 'NORMAL',
      },
    },
    { deleteSheet: { sheetId } },
  );
  return requests;
}

export class GoogleSheets {
  private readonly url: string;

  constructor(
    private readonly credentials: GoogleCredentials,
    spreadsheetId: string,
  ) {
    if (!/^[A-Za-z0-9_-]{1,255}$/.test(spreadsheetId)) {
      throw new GoogleSheetsError('Enter a valid Google Sheets spreadsheet URL.');
    }
    this.url = `${SHEETS_URL}/${spreadsheetId}`;
  }

  private async authorize(): Promise<string> {
    const { client_email, private_key } = parseCredentials(this.credentials);
    const issued = Math.floor(Date.now() / 1000);
    const claims = encode({
      iss: client_email,
      scope: SHEETS_SCOPE,
      aud: TOKEN_URL,
      iat: issued,
      exp: issued + 3_600,
    });
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${claims}`;
    let signature: string;
    try {
      signature = sign('RSA-SHA256', Buffer.from(unsigned), private_key).toString('base64url');
    } catch {
      throw new GoogleSheetsError(
        'Google rejected the service account key. Check or replace the key.',
      );
    }
    const token = await json(
      await request(TOKEN_URL, {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: `${unsigned}.${signature}`,
        }),
      }),
    );
    const result = z
      .object({ access_token: z.string().regex(/^[\x21-\x7e]{1,8192}$/) })
      .safeParse(token);
    if (!result.success)
      throw new GoogleSheetsError('Google returned an unexpected response. Try again.');
    return result.data.access_token;
  }

  private async sheets(token: string): Promise<Sheet[]> {
    const fields =
      'sheets(properties(sheetId,title,hidden,sheetType,gridProperties(rowCount,columnCount)),developerMetadata(metadataKey,metadataValue,visibility))';
    const response = await request(`${this.url}?${new URLSearchParams({ fields })}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const parsed = sheetList.safeParse(await json(response));
    if (!parsed.success)
      throw new GoogleSheetsError('Google returned an unexpected spreadsheet. Try again.');
    return parsed.data.sheets;
  }

  private async batch(token: string, requests: SheetRequest[], background = true): Promise<void> {
    if (!requests.length) return;
    const body = JSON.stringify({ requests });
    if (Buffer.byteLength(body) > MAX_BATCH_BYTES) {
      throw new GoogleSheetsError(
        'The attendance export is too large for one Google Sheets update.',
      );
    }
    for (let attempt = 0; ; attempt++) {
      if (background) await reserveWrite();
      try {
        const response = await request(`${this.url}:batchUpdate`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body,
        });
        await response.body?.cancel().catch(() => {});
        return;
      } catch (error) {
        // Quota rejections do not apply the batch. Transport and server failures
        // can have an uncertain outcome, so leave them to publication recovery.
        if (!background || !(error instanceof GoogleQuotaError) || attempt >= 3) throw error;
        await delay(Math.max(error.retryAfter, 1_000 * 2 ** attempt + randomInt(0, 1_000)));
      }
    }
  }

  async test(): Promise<void> {
    const token = await this.authorize();
    const sheets = await this.sheets(token);
    const probe = allocateTab(
      new Set(sheets.map((sheet) => sheet.properties.sheetId)),
      new Set(sheets.map((sheet) => sheet.properties.title.toLowerCase())),
    );
    await this.batch(
      token,
      [addSheet(probe, 1), { deleteSheet: { sheetId: probe.sheetId } }],
      false,
    );
  }

  private async fill(token: string, { stage, season }: Destination) {
    const { sheetId } = stage;
    let startRow = 0;
    let bytes = 0;
    let rows: { values: ReturnType<typeof value>[] }[] = [];
    const flush = async (formats: SheetRequest[] = []) => {
      if (!rows.length) return;
      await this.batch(token, [
        {
          updateCells: {
            start: { sheetId, rowIndex: startRow, columnIndex: 0 },
            rows,
            fields: 'userEnteredValue',
          },
        },
        ...formats,
      ]);
      startRow += rows.length;
      rows = [];
      bytes = 0;
    };
    for (const row of season.rows) {
      const data = { values: row.map(value) };
      const size = Buffer.byteLength(JSON.stringify(data)) + 1;
      if (rows.length && bytes + size > MAX_BATCH_BYTES - 4_096) await flush();
      rows.push(data);
      bytes += size;
    }
    await flush(
      season.rows.length === 1
        ? []
        : numberFormats.map(({ startColumnIndex, endColumnIndex, type, pattern }) => ({
            repeatCell: {
              range: {
                sheetId,
                startColumnIndex,
                endColumnIndex,
                startRowIndex: 1,
                endRowIndex: season.rows.length,
              },
              cell: { userEnteredFormat: { numberFormat: { type, pattern } } },
              fields: 'userEnteredFormat.numberFormat',
            },
          })),
    );
  }

  private async discard(token: string, sheets: Sheet[]) {
    await this.batch(
      token,
      sheets.map(({ properties: { sheetId } }) => ({ deleteSheet: { sheetId } })),
    );
  }

  async publish(seasons: Season[]): Promise<void> {
    if (!seasons.length) return;
    const token = await this.authorize();
    const sheets = await this.sheets(token);
    const destinations = plan(sheets, seasons);
    const now = Date.now();
    const run = `${now}-${randomUUID()}`;
    await this.discard(
      token,
      sheets.filter((sheet) => {
        const oldRun = stageRun(sheet);
        const started = oldRun && /^([0-9]{13})-[a-f0-9-]{36}$/.exec(oldRun)?.[1];
        return Boolean(started && Number(started) <= now - STALE_STAGE_MS);
      }),
    );
    try {
      await this.batch(
        token,
        destinations.flatMap(({ stage, season }) => [
          addSheet(stage, season.rows.length),
          createMetadata(stage.sheetId, STAGE_KEY, run),
        ]),
      );
      for (const destination of destinations) await this.fill(token, destination);
      // The only batch that touches published tabs is atomic. A fill or validation failure
      // leaves every published sheet intact.
      await this.batch(
        token,
        destinations.flatMap((destination) => commit(destination, run)),
      );
    } catch (error) {
      // A timeout can occur after Google commits. Only delete tabs still marked as stages
      // from this run so cleanup cannot remove a newly published season.
      try {
        await this.discard(
          token,
          (await this.sheets(token)).filter((sheet) => stageRun(sheet) === run),
        );
      } catch {
        // A later publication can remove abandoned stages after the recovery window.
      }
      throw error;
    }
  }
}
