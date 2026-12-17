export const googleSpreadsheetId = 'basecamp-browser-test-sheet';

type Cell = string | number | boolean | null;
type CellData = {
  userEnteredValue?: { stringValue?: string; numberValue?: number; boolValue?: boolean };
};
type Grid = { rowCount: number; columnCount: number };
type Properties = {
  sheetId: number;
  title: string;
  hidden?: boolean;
  sheetType?: 'GRID';
  gridProperties?: Partial<Grid>;
};
type Metadata = {
  metadataKey: string;
  metadataValue: string;
  visibility: string;
  location: { sheetId: number };
};
type Sheet = {
  properties: Properties & { gridProperties: Grid };
  developerMetadata: (Metadata & { metadataId: number })[];
  rows: Cell[][];
  writes: number;
};
type Operation =
  | { addSheet: { properties: Properties } }
  | { deleteSheet: { sheetId: number } }
  | { updateSheetProperties: { properties: Partial<Properties> & { sheetId: number } } }
  | { createDeveloperMetadata: { developerMetadata: Metadata } }
  | {
      deleteDeveloperMetadata: {
        dataFilter: {
          developerMetadataLookup: {
            metadataId?: number;
            metadataKey?: string;
            metadataValue?: string;
            metadataLocation?: { sheetId: number };
          };
        };
      };
    }
  | {
      updateCells: {
        start?: { sheetId: number; rowIndex: number; columnIndex: number };
        range?: { sheetId: number };
        rows?: { values: CellData[] }[];
      };
    }
  | { copyPaste: { source: { sheetId: number }; destination: { sheetId: number } } }
  | { appendDimension: { sheetId: number; dimension: 'ROWS' | 'COLUMNS'; length: number } }
  | { repeatCell: unknown };

export type PublishedSheet = { id: number; title: string; rows: Cell[][]; writes: number };

const spreadsheetPath = `/v4/spreadsheets/${googleSpreadsheetId}`;
const accessToken = 'synthetic-google-access-token';
const notes: Sheet = {
  properties: {
    sheetId: 1,
    title: 'Team notes',
    sheetType: 'GRID',
    gridProperties: { rowCount: 100, columnCount: 26 },
  },
  developerMetadata: [],
  rows: [['This tab belongs to the team.']],
  writes: 0,
};
let sheets = new Map([[notes.properties.sheetId, notes]]);
let nextMetadataId = 1;

export function publishedSheets(): PublishedSheet[] {
  return [...sheets.values()]
    .filter(({ properties }) => !properties.hidden)
    .map(({ properties, rows, writes }) => ({
      id: properties.sheetId,
      title: properties.title,
      rows,
      writes,
    }));
}

function applyOperations(operations: Operation[]) {
  const updated = structuredClone(sheets);
  function sheet(id: number) {
    const match = updated.get(id);
    if (!match) throw new Error(`Google request refers to missing sheet ID ${id}`);
    return match;
  }

  for (const operation of operations) {
    if ('addSheet' in operation) {
      const { properties } = operation.addSheet;
      if (updated.has(properties.sheetId)) throw new Error('Duplicate Google sheet ID');
      updated.set(properties.sheetId, {
        properties: {
          sheetType: 'GRID',
          ...properties,
          gridProperties: { rowCount: 1000, columnCount: 26, ...properties.gridProperties },
        },
        developerMetadata: [],
        rows: [],
        writes: 0,
      });
    } else if ('deleteSheet' in operation) {
      updated.delete(operation.deleteSheet.sheetId);
    } else if ('updateSheetProperties' in operation) {
      const { properties } = operation.updateSheetProperties;
      const entry = sheet(properties.sheetId);
      if (entry.properties.hidden && properties.hidden === false) entry.writes += 1;
      entry.properties = {
        ...entry.properties,
        ...properties,
        gridProperties: { ...entry.properties.gridProperties, ...properties.gridProperties },
      };
    } else if ('createDeveloperMetadata' in operation) {
      const { developerMetadata } = operation.createDeveloperMetadata;
      sheet(developerMetadata.location.sheetId).developerMetadata.push({
        ...developerMetadata,
        metadataId: nextMetadataId++,
      });
    } else if ('deleteDeveloperMetadata' in operation) {
      const { developerMetadataLookup: lookup } = operation.deleteDeveloperMetadata.dataFilter;
      for (const entry of updated.values()) {
        entry.developerMetadata = entry.developerMetadata.filter((metadata) => {
          return (
            (lookup.metadataId != null && metadata.metadataId !== lookup.metadataId) ||
            (lookup.metadataKey != null && metadata.metadataKey !== lookup.metadataKey) ||
            (lookup.metadataValue != null && metadata.metadataValue !== lookup.metadataValue) ||
            (lookup.metadataLocation != null &&
              metadata.location.sheetId !== lookup.metadataLocation.sheetId)
          );
        });
      }
    } else if ('updateCells' in operation) {
      const { start, range, rows = [] } = operation.updateCells;
      if (start) {
        const entry = sheet(start.sheetId);
        rows.forEach(({ values }, index) => {
          const rowIndex = start.rowIndex + index;
          const row = entry.rows[rowIndex] ?? [];
          values.forEach(({ userEnteredValue }, column) => {
            row[start.columnIndex + column] =
              userEnteredValue?.stringValue ??
              userEnteredValue?.numberValue ??
              userEnteredValue?.boolValue ??
              null;
          });
          entry.rows[rowIndex] = row;
        });
      } else if (range && rows.length === 0) {
        sheet(range.sheetId).rows = [];
      } else {
        throw new Error('Unexpected Google updateCells range');
      }
    } else if ('copyPaste' in operation) {
      const { source, destination } = operation.copyPaste;
      const entry = sheet(destination.sheetId);
      entry.rows = structuredClone(sheet(source.sheetId).rows);
      entry.writes += 1;
    } else if ('appendDimension' in operation) {
      const { sheetId, dimension, length } = operation.appendDimension;
      const grid = sheet(sheetId).properties.gridProperties;
      grid[dimension === 'ROWS' ? 'rowCount' : 'columnCount'] += length;
    } else if (!('repeatCell' in operation)) {
      throw new Error(`Unexpected Google operation: ${Object.keys(operation).join(', ')}`);
    }
  }
  sheets = updated;
}

export async function googleFetch(request: Request, url: URL): Promise<Response> {
  if (
    url.origin === 'https://oauth2.googleapis.com' &&
    url.pathname === '/token' &&
    request.method === 'POST'
  ) {
    const form = new URLSearchParams(await request.text());
    if (
      form.get('grant_type') !== 'urn:ietf:params:oauth:grant-type:jwt-bearer' ||
      !form.get('assertion')
    ) {
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    }
    return Response.json({ access_token: accessToken, token_type: 'Bearer', expires_in: 3600 });
  }
  if (request.headers.get('authorization') !== `Bearer ${accessToken}`)
    return new Response(null, { status: 401 });
  if (url.pathname === spreadsheetPath && request.method === 'GET') {
    return Response.json({
      sheets: [...sheets.values()].map(({ properties, developerMetadata }) => ({
        properties,
        developerMetadata,
      })),
    });
  }
  if (url.pathname === `${spreadsheetPath}:batchUpdate` && request.method === 'POST') {
    const { requests } = (await request.json()) as { requests: Operation[] };
    applyOperations(requests);
    return Response.json({ replies: requests.map(() => ({})) });
  }
  throw new Error(`Unexpected Google request: ${request.method} ${url.pathname}`);
}
