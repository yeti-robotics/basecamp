import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProcurementService } from './procurement.service.js';

function fixture(results: unknown[][]) {
  const writes: unknown[] = [];
  const select = vi.fn(() => {
    const rows = results.shift() ?? [];
    const query = Promise.resolve(rows);
    Object.assign(query, {
      from: () => query,
      innerJoin: () => query,
      where: () => query,
      limit: async () => rows,
      for: async () => rows,
    });
    return query;
  });
  const tx = {
    execute: vi.fn(),
    select,
    insert: () => ({
      values: (value: unknown) => {
        writes.push(value);
        return Object.assign(Promise.resolve(undefined), { returning: async () => [{ id: 7 }] });
      },
    }),
    update: () => ({
      set: (value: unknown) => {
        writes.push(value);
        return { where: async () => undefined };
      },
    }),
  };
  const db = { transaction: (run: (value: typeof tx) => unknown) => run(tx) };
  const service = new ProcurementService(
    { db } as never,
    { get: async () => 'America/New_York' } as never,
  );
  return { service, writes };
}

describe('procurement writes', () => {
  it('validates part, order, movement and transition input before writing', async () => {
    const { service, writes } = fixture([]);
    await expect(
      service.create('member', { name: 'Bearing', partNumber: 'B', source: 'purchased' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createOrder('member', { partId: 1, seller: ' ', quantity: 2 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.adjust('member', 1, { delta: 0, reason: 'test' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.updateOrder('member', 1, { status: 'unknown' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.transition('member', 1, { status: 'complete', completedQuantity: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(writes).toEqual([]);
  });

  it('allows an active student to request a purchased part but denies stock changes', async () => {
    const student = { role: 'student' };
    const { service, writes } = fixture([[student], [{ id: 4, source: 'purchased' }], [student]]);
    await expect(
      service.createOrder('student', { partId: 4, seller: ' Supplier ', quantity: 3 }),
    ).resolves.toEqual({ id: 7 });
    expect(writes).toContainEqual(
      expect.objectContaining({
        part_id: 4,
        seller: 'Supplier',
        quantity: 3,
        order_state: 'requested',
      }),
    );
    await expect(
      service.adjust('student', 4, { delta: 1, reason: 'count' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('creates distinct purchased and manufactured catalog entries', async () => {
    const { service, writes } = fixture([[{ role: 'mentor' }], [{ role: 'mentor' }]]);
    await service.create('mentor', {
      name: 'Bearing',
      partNumber: 'B',
      source: 'purchased',
      upc: ' 123 ',
    });
    await service.create('mentor', { name: 'Bracket', partNumber: 'C', source: 'manufactured' });
    expect(writes).toContainEqual(
      expect.objectContaining({ source: 'purchased', upc_code: '123', manufacturing_status: null }),
    );
    expect(writes).toContainEqual(
      expect.objectContaining({
        source: 'manufactured',
        upc_code: null,
        manufacturing_status: 'designing',
      }),
    );
  });

  it('writes a receipt only for an ordered item and rejects skipped or duplicate transitions', async () => {
    const mentor = { role: 'mentor' };
    const { service, writes } = fixture([
      [mentor],
      [{ id: 9, part_id: 4, quantity: 3, order_state: 'ordered' }],
      [{ id: 4 }],
      [mentor],
      [{ id: 9, part_id: 4, quantity: 3, order_state: 'received' }],
    ]);
    await expect(service.updateOrder('mentor', 9, { status: 'received' })).resolves.toEqual({
      id: 9,
      status: 'received',
    });
    expect(writes).toContainEqual(
      expect.objectContaining({ part_id: 4, order_id: 9, quantity_delta: 3, kind: 'receipt' }),
    );
    await expect(service.updateOrder('mentor', 9, { status: 'received' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('rejects adjustments that exceed available stock', async () => {
    const { service, writes } = fixture([[{ role: 'mentor' }], [{ id: 4 }], [{ quantity: 1 }]]);
    await expect(service.adjust('mentor', 4, { delta: -2, reason: 'Use' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(writes).toEqual([]);
  });
  it('records a catalog change and rejects stale edits without overwriting it', async () => {
    const mentor = { role: 'mentor' };
    const part = {
      id: 4,
      source: 'purchased',
      name: 'Bearing',
      description: null,
      revision: null,
      category: null,
      upc_code: '123',
      version: 0,
    };
    const { service, writes } = fixture([[mentor], [part], [mentor], [{ ...part, version: 1 }]]);
    const input = {
      name: 'Bearing',
      description: 'Steel',
      revision: 'A',
      category: 'Drive',
      upc: '123',
      version: 0,
    };
    await expect(service.edit('mentor', 4, input)).resolves.toEqual({ id: 4 });
    expect(writes).toContainEqual(
      expect.objectContaining({ revision: 'A', category: 'Drive', version: 1 }),
    );
    expect(writes).toContainEqual(
      expect.objectContaining({ part_id: 4, revision: 'A', user_id: 'mentor' }),
    );
    await expect(service.edit('mentor', 4, input)).rejects.toBeInstanceOf(ConflictException);
    expect(writes).toHaveLength(2);
  });
});
