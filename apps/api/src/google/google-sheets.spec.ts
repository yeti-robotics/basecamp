import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoogleSheets, GoogleSheetsError, parseCredentials } from './google-sheets.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const credentials = {
  client_email: 'exports@basecamp-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};
const spreadsheet = 'https://sheets.googleapis.com/v4/spreadsheets/test-spreadsheet';
const batchUrl = `${spreadsheet}:batchUpdate`;
const oauth = 'https://oauth2.googleapis.com/token';
const seasonKey = 'basecamp.attendance.season';
const header = Array.from({ length: 7 }, (_, index) => `Column ${index}`);
const record = ['=1+1', null, 46_023, 46_023.5, 46_023.6, false, true];

function sheet(sheetId: number, title: string, metadataValue?: string) {
  return {
    properties: { sheetId, title, gridProperties: { rowCount: 18_000, columnCount: 26 } },
    developerMetadata: metadataValue
      ? [{ metadataKey: seasonKey, metadataValue, visibility: 'PROJECT' }]
      : [],
  };
}

function stubGoogle({
  sheets = [],
  update = () => Response.json({}),
}: {
  sheets?: unknown[];
  update?: (requests: Record<string, unknown>[]) => Response;
} = {}) {
  const batches: Record<string, unknown>[][] = [];
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    if (input === oauth) {
      return Response.json({ access_token: 'fixture-token' });
    }
    expect(input.startsWith(spreadsheet)).toBe(true);
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture-token');
    if (input.startsWith(`${spreadsheet}?`) && !init?.method) {
      return Response.json({ sheets });
    }
    expect(input).toBe(batchUrl);
    expect(init?.method).toBe('POST');
    const { requests } = JSON.parse(String(init?.body));
    batches.push(requests);
    return update(requests);
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, batches };
}

afterEach(() => vi.unstubAllGlobals());

describe('GoogleSheets', () => {
  it('authenticates with a signed Sheets-only assertion and tests write access without keeping a tab', async () => {
    const { fetch, batches } = stubGoogle();
    await new GoogleSheets(credentials, 'test-spreadsheet').test();

    const [url, options] = fetch.mock.calls[0]!;
    expect(url).toBe(oauth);
    expect(options).toMatchObject({ method: 'POST', redirect: 'error' });
    const form = new URLSearchParams(String(options?.body));
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const [header, claims, signature] = form.get('assertion')!.split('.');
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toMatchObject({ alg: 'RS256' });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({
      aud: oauth,
      iss: credentials.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
    });
    expect(
      verify(
        'RSA-SHA256',
        Buffer.from(`${header}.${claims}`),
        createPublicKey(privateKey),
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);

    expect(batches).toEqual([
      [
        {
          addSheet: {
            properties: expect.objectContaining({ sheetId: expect.any(Number), hidden: true }),
          },
        },
        { deleteSheet: { sheetId: expect.any(Number) } },
      ],
    ]);
    const [create, remove] = batches[0];
    expect(remove).toEqual({
      deleteSheet: {
        sheetId: (create.addSheet as { properties: { sheetId: number } }).properties.sheetId,
      },
    });
  });

  it('validates service account JSON without accepting an uploaded token endpoint', () => {
    expect(
      parseCredentials({
        ...credentials,
        type: 'service_account',
        token_uri: 'https://elsewhere.example',
      }),
    ).toEqual(credentials);
    expect(() => parseCredentials({ ...credentials, type: 'authorized_user' })).toThrow(
      GoogleSheetsError,
    );
    expect(() => parseCredentials({ ...credentials, private_key: 'provider-secret' })).toThrow(
      'Upload a valid Google service account JSON key.',
    );
    expect(() => new GoogleSheets(credentials, '../unsafe')).toThrow(GoogleSheetsError);
  });

  it('reports a safe error when Google allows reads without allowing writes', async () => {
    const { batches } = stubGoogle({
      sheets: [sheet(4, 'Reporting')],
      update: () => Response.json({ error: 'private provider details' }, { status: 403 }),
    });
    await expect(new GoogleSheets(credentials, 'test-spreadsheet').test()).rejects.toThrow(
      'share the spreadsheet with the service account as Editor',
    );
    expect(batches).toHaveLength(1);
  });

  it('retries a quota rejection with the same staged batch after a delay', async () => {
    const attempts: number[] = [];
    const { batches } = stubGoogle({
      update: () => {
        attempts.push(performance.now());
        return attempts.length === 1 ? new Response(null, { status: 429 }) : Response.json({});
      },
    });
    await new GoogleSheets(credentials, 'test-spreadsheet').publish([
      { id: 7, name: '2026–27', rows: [header] },
    ]);
    expect(attempts[1] - attempts[0]).toBeGreaterThanOrEqual(990);
    expect(batches[0]).toEqual(batches[1]);
    expect(batches.at(-1)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ updateSheetProperties: expect.any(Object) }),
      ]),
    );
  });

  it('uploads every row in bounded batches before replacing an existing tab in place and publishing a new tab', async () => {
    const { batches, fetch } = stubGoogle({
      sheets: [sheet(0, 'Reporting'), sheet(8, 'Old season title', '77')],
    });
    const rows = [header, ...Array.from({ length: 10_341 }, () => record)];
    await new GoogleSheets(credentials, 'test-spreadsheet').publish([
      { id: 77, name: '2026–27', rows },
      { id: 80, name: '2027–28', rows: [header] },
    ]);
    const stageMetadata = batches[0].filter((request) => request.createDeveloperMetadata);
    expect(stageMetadata).toHaveLength(2);
    const [oldStage, newStage] = stageMetadata.map((request) => {
      const metadata = (
        request.createDeveloperMetadata as {
          developerMetadata: {
            metadataKey: string;
            visibility: string;
            location: { sheetId: number };
          };
        }
      ).developerMetadata;
      expect(metadata).toMatchObject({
        metadataKey: 'basecamp.attendance.stage',
        visibility: 'PROJECT',
      });
      return metadata.location.sheetId;
    });

    let written = 0;
    let chunks = 0;
    for (const request of batches.slice(1, -1).flat()) {
      if (!request.updateCells) continue;
      const update = request.updateCells as {
        start: { sheetId: number; rowIndex: number };
        rows: { values: unknown[] }[];
      };
      expect([oldStage, newStage]).toContain(update.start.sheetId);
      if (update.start.sheetId !== oldStage) continue;
      expect(update.start.rowIndex).toBe(written);
      if (written === 0) {
        expect(update.rows[1].values).toMatchObject([
          { userEnteredValue: { stringValue: '=1+1' } },
          {},
          { userEnteredValue: { numberValue: 46_023 } },
          { userEnteredValue: { numberValue: 46_023.5 } },
          { userEnteredValue: { numberValue: 46_023.6 } },
          { userEnteredValue: { boolValue: false } },
          { userEnteredValue: { boolValue: true } },
        ]);
      }
      written += update.rows.length;
      chunks++;
    }
    expect(written).toBe(rows.length);
    expect(chunks).toBeGreaterThan(1);
    expect(
      fetch.mock.calls
        .filter(([url]) => url === batchUrl)
        .every(([, init]) => Buffer.byteLength(String(init?.body)) <= 1_500_000),
    ).toBe(true);
    expect(batches.slice(1, -1).flat()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          repeatCell: expect.objectContaining({
            range: expect.objectContaining({
              sheetId: oldStage,
              startColumnIndex: 2,
              endColumnIndex: 3,
            }),
            cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } } },
          }),
        }),
        expect.objectContaining({
          repeatCell: expect.objectContaining({
            range: expect.objectContaining({
              sheetId: oldStage,
              startColumnIndex: 3,
              endColumnIndex: 5,
            }),
            cell: { userEnteredFormat: { numberFormat: { type: 'TIME', pattern: 'hh:mm:ss' } } },
          }),
        }),
      ]),
    );
    expect(batches.at(-1)).toEqual([
      { updateSheetProperties: { properties: { sheetId: 8, title: '2026–27' }, fields: 'title' } },
      {
        updateCells: {
          range: {
            sheetId: 8,
            startRowIndex: 0,
            endRowIndex: 18_000,
            startColumnIndex: 0,
            endColumnIndex: 12,
          },
          rows: [],
          fields: 'userEnteredValue,userEnteredFormat',
        },
      },
      {
        copyPaste: {
          source: {
            sheetId: oldStage,
            startRowIndex: 0,
            endRowIndex: rows.length,
            startColumnIndex: 0,
            endColumnIndex: 7,
          },
          destination: {
            sheetId: 8,
            startRowIndex: 0,
            endRowIndex: rows.length,
            startColumnIndex: 0,
            endColumnIndex: 7,
          },
          pasteType: 'PASTE_NORMAL',
          pasteOrientation: 'NORMAL',
        },
      },
      { deleteSheet: { sheetId: oldStage } },
      {
        updateSheetProperties: {
          properties: { sheetId: newStage, title: '2027–28', hidden: false },
          fields: 'title,hidden',
        },
      },
      { deleteDeveloperMetadata: expect.any(Object) },
      {
        createDeveloperMetadata: {
          developerMetadata: {
            metadataKey: seasonKey,
            metadataValue: '80',
            visibility: 'PROJECT',
            location: { sheetId: newStage },
          },
        },
      },
    ]);
  });

  it('limits cleanup to the available grid on a seven-column season tab', async () => {
    const season = sheet(8, '2026', '77');
    season.properties.gridProperties.columnCount = 7;
    const { batches } = stubGoogle({ sheets: [season] });

    await new GoogleSheets(credentials, 'test-spreadsheet').publish([
      { id: 77, name: '2026', rows: [header] },
    ]);

    expect(batches.at(-1)).toContainEqual({
      updateCells: expect.objectContaining({
        range: expect.objectContaining({ sheetId: 8, endColumnIndex: 7 }),
        rows: [],
      }),
    });
  });

  it('rejects a season title already used by a reporting tab before making any updates', async () => {
    const reporting = sheet(3, 'Season Report');
    reporting.developerMetadata.push({
      metadataKey: seasonKey,
      metadataValue: '3',
      visibility: 'DOCUMENT',
    });
    const { batches } = stubGoogle({ sheets: [reporting] });
    await expect(
      new GoogleSheets(credentials, 'test-spreadsheet').publish([
        { id: 3, name: 'Season report', rows: [header] },
      ]),
    ).rejects.toThrow('A season sheet name is already in use.');
    expect(batches).toHaveLength(0);
  });

  it('cleans up only its own hidden stage after Google rejects a data chunk', async () => {
    const workbook = [sheet(1, 'Reporting'), sheet(2, '2026–27', '7')];
    const stages: number[] = [];
    const { batches } = stubGoogle({
      sheets: workbook,
      update: (requests) => {
        for (const request of requests) {
          if (request.addSheet) {
            const { properties } = request.addSheet as {
              properties: ReturnType<typeof sheet>['properties'];
            };
            stages.push(properties.sheetId);
            workbook.push({ properties, developerMetadata: [] });
          }
          if (request.createDeveloperMetadata) {
            const { developerMetadata } = request.createDeveloperMetadata as {
              developerMetadata: ReturnType<typeof sheet>['developerMetadata'][number] & {
                location: { sheetId: number };
              };
            };
            workbook
              .find(({ properties }) => properties.sheetId === developerMetadata.location.sheetId)
              ?.developerMetadata.push(developerMetadata);
          }
          if (request.updateCells) {
            return Response.json({ error: 'private provider details' }, { status: 400 });
          }
        }
        return Response.json({});
      },
    });
    await expect(
      new GoogleSheets(credentials, 'test-spreadsheet').publish([
        { id: 7, name: '2026–27', rows: [header, record] },
      ]),
    ).rejects.toThrow('Google Sheets rejected the update.');
    expect(batches).toHaveLength(3);
    expect(batches.at(-1)).toEqual(stages.map((sheetId) => ({ deleteSheet: { sheetId } })));
  });
});
