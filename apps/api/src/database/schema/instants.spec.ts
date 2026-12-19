import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { expect, it } from 'vitest';
import * as schema from './index.js';

it('stores every timestamp as an instant, independent of the PostgreSQL session zone', () => {
  const naive: string[] = [];
  for (const table of Object.values(schema)) {
    if (!is(table, PgTable)) continue;
    const { name, columns } = getTableConfig(table);
    for (const column of columns) {
      const type = column.getSQLType();
      if (type.startsWith('timestamp') && !type.endsWith('with time zone'))
        naive.push(`${name}.${column.name}`);
    }
  }
  expect(naive).toEqual([]);
});
