import { beforeEach, expect, it, vi } from 'vitest';
import { apiFetch } from './api-server';
import { getActiveRosterMembers, getRosterView } from './roster';

vi.mock('./api-server', () => ({ apiFetch: vi.fn() }));
const request = vi.mocked(apiFetch);
const active = { userId: '1', state: 'active' };
const current = {
  season: { id: 2 },
  members: [active, { userId: '2', state: 'removed' }],
  canManage: true,
  seasons: [],
};

beforeEach(() => {
  request.mockReset();
});

it('requests only active editor choices without a management lookup', async () => {
  request.mockResolvedValueOnce(Response.json(current));
  expect(await getActiveRosterMembers()).toEqual([active]);
  expect(request.mock.calls).toEqual([['/api/roster/current']]);
});

it('distinguishes unavailable options from an empty roster', async () => {
  request
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ members: [] }));
  expect(await getActiveRosterMembers()).toBeNull();
  expect(await getActiveRosterMembers()).toEqual([]);
});

it('authorizes the requested season without reloading the current roster', async () => {
  request
    .mockResolvedValueOnce(Response.json(current))
    .mockResolvedValueOnce(Response.json({ season: { id: 1 }, members: [] }));
  expect(await getRosterView(1)).toMatchObject({
    selectedSeasonId: 1,
    season: { id: 1 },
    members: [],
  });
  expect(request.mock.calls).toEqual([
    ['/api/roster/current'],
    ['/api/roster/seasons/1?includeRemoved=true'],
  ]);
});

it('never labels current data as historical on failure', async () => {
  request
    .mockResolvedValueOnce(Response.json(current))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  expect((await getRosterView(1))?.selectedSeasonId).toBeUndefined();
});

it('loads the full authorized roster in a single request', async () => {
  request.mockResolvedValueOnce(Response.json(current));
  expect(await getRosterView()).toEqual({ ...current, ownMember: null });
  expect(request.mock.calls).toEqual([['/api/roster/current?includeRemoved=ifAllowed']]);
});
