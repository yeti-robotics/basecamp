import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('machine import scopes, ownership, retries, corrections, rotation and revocation', async ({
  page,
  request,
}) => {
  await page.route('https://discord.com/api/oauth2/authorize?*', (route) => {
    const url = new URL(route.request().url());
    const callback = new URL(url.searchParams.get('redirect_uri')!);
    callback.searchParams.set('code', 'admin');
    callback.searchParams.set('state', url.searchParams.get('state')!);
    return route.fulfill({ status: 302, headers: { location: callback.href } });
  });
  await page.goto('/auth?redirect=/settings/integrations');
  await page.getByRole('button', { name: 'Sign in with Discord' }).click();
  await expect(page).toHaveURL('/settings/integrations');
  const tokens = '/api/integrations/tokens';
  const api = `${process.env.API_INTERNAL_URL}/api/imports`;
  const create = async (scopes: string[]) => {
    const res = await page.request.post(tokens, { data: { name: 'Fixture import', scopes } });
    expect(res.status()).toBe(201);
    return res.json() as Promise<{ token: string; id: number }>;
  };
  const scopes = [
    'members:resolve',
    'outreach:import',
    'outreach:impact',
    'outreach:read',
    'outreach:programs:read',
  ];
  const client = await create(scopes);
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  const headers = auth(client.token);
  const limited = await create(['outreach:read']);
  const discordId = '100000000000000987';
  const mentorId = '100000000000000002';
  const adminId = '100000000000000005';
  const credit = { discordId, sourceIds: [randomUUID(), randomUUID()], seconds: 14400 };
  const mentorCredit = { discordId: mentorId, sourceIds: [randomUUID()], seconds: 7200 };
  const event = {
    day: new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10),
    externalId: randomUUID(),
    name: 'Import rehearsal',
    category: 'Community',
    programId: null,
    engagements: 0,
    credits: [credit, mentorCredit],
  };
  const put = (data: unknown, token = client.token) =>
    request.put(`${api}/outreach`, { headers: auth(token), data });
  expect((await page.request.get(`${api}/outreach`)).status()).toBe(401);
  expect((await put(event, limited.token)).status()).toBe(403);
  const resolved = await request.post(`${api}/resolve`, {
    headers,
    data: { discordIds: [discordId, mentorId, adminId, '100000000000001000'] },
  });
  expect(resolved.status()).toBe(201);
  expect((await resolved.json()).matched.sort()).toEqual([discordId, mentorId, adminId].sort());
  const cat = await request.get(`${api}/catalog`, { headers });
  expect(cat.ok()).toBe(true);
  expect((await put({ ...event, credits: [credit, credit] })).status()).toBe(400);
  const result = await put(event);
  expect(result.status(), await result.text()).toBe(200);
  const { id, changed } = await result.json();
  expect(changed).toBe(true);
  expect(await (await put(event)).json()).toEqual({ id, changed: false });
  const correction = { ...event, engagements: 39, credits: [{ ...credit, seconds: 360900 }] };
  expect(await (await put(correction)).json()).toEqual({ id, changed: true });
  expect(
    (await put({ ...event, credits: [{ ...credit, sourceIds: [credit.sourceIds[0]] }] })).status(),
  ).toBe(409);
  expect((await put({ ...event, name: 'Second event', externalId: randomUUID() })).status()).toBe(
    409,
  );
  expect((await put(event, (await create(scopes)).token)).status()).toBe(409);
  const read = async (token: string) => request.get(`${api}/outreach`, { headers: auth(token) });
  expect(await (await read(limited.token)).json()).toEqual({ events: [] });
  expect(await (await read(client.token)).json()).toEqual({
    events: [
      {
        ...correction,
        credits: [
          { ...correction.credits[0], sourceIds: [...credit.sourceIds].sort() },
          mentorCredit,
        ],
      },
    ],
  });
  const report = {
    status: 'warning',
    credits: 2,
    pending: 2,
    warnings: 1,
    message: 'Review changed rows',
  };
  expect((await request.post(`${api}/report`, { headers, data: report })).ok()).toBe(true);
  const clients = await (await page.request.get(tokens)).json();
  expect(clients.find((c: { id: number }) => c.id === client.id).report).toEqual(report);
  const rotated = await (
    await page.request.post(`${tokens}/${client.id}/rotate`, { data: {} })
  ).json();
  expect((await read(client.token)).status()).toBe(401);
  expect((await read(rotated.token)).status()).toBe(200);
  expect((await page.request.post(`${tokens}/${client.id}/revoke`, { data: {} })).ok()).toBe(true);
  expect((await read(rotated.token)).status()).toBe(401);
});
