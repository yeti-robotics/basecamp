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

it('loads a selected past season in a single request', async () => {
  const past = { ...current, season: { id: 1 }, members: [], selectedSeasonId: 1 };
  request.mockResolvedValueOnce(Response.json(past));
  expect(await getRosterView(1)).toEqual({ ...past, ownMember: null });
  expect(request.mock.calls).toEqual([['/api/roster/view?seasonId=1']]);
});

it.each([404, 503])('never labels current data as historical on failure (%i)', async (status) => {
  request.mockResolvedValueOnce(new Response(null, { status }));
  expect(await getRosterView(1)).toBeNull();
  expect(request).toHaveBeenCalledOnce();
});

it('loads the full authorized roster in a single request', async () => {
  request.mockResolvedValueOnce(Response.json(current));
  expect(await getRosterView()).toEqual({ ...current, ownMember: null });
  expect(request.mock.calls).toEqual([['/api/roster/view']]);
});

it('shows a Mentor the current roster when they ask for a past season', async () => {
  const mentorView = { ...current, canManage: false };
  request
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(Response.json(mentorView));
  expect(await getRosterView(1)).toEqual({ ...mentorView, ownMember: null });
  expect(request.mock.calls).toEqual([['/api/roster/view?seasonId=1'], ['/api/roster/view']]);
});

it('keeps students on their own assignment view', async () => {
  const own = { id: 5, userId: '1', role: 'student', state: 'active' };
  request
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(Response.json(own));
  expect(await getRosterView()).toEqual({
    season: null,
    members: [],
    canManage: false,
    seasons: [],
    ownMember: own,
  });
  expect(request.mock.calls).toEqual([['/api/roster/view'], ['/api/roster/me']]);
});
