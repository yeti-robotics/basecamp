import { expect, type Page, test } from '@playwright/test';

const settings = '/settings/integrations';
const tokens = '/api/integrations/tokens';

async function signIn(page: Page, identity: 'admin' | 'mentor') {
  await page.context().route('https://discord.com/api/oauth2/authorize?*', async (route) => {
    const request = new URL(route.request().url());
    const callback = new URL(request.searchParams.get('redirect_uri') ?? '');
    expect(callback.href).toBe('http://127.0.0.1:43170/api/auth/callback/discord');
    const state = request.searchParams.get('state');
    expect(state).toBeTruthy();
    callback.searchParams.set('state', state ?? '');
    callback.searchParams.set('code', identity);
    await route.fulfill({ status: 302, headers: { location: callback.href } });
  });
  await page.goto(`/auth?redirect=${encodeURIComponent(settings)}`);
  await page.getByRole('button', { name: 'Sign in with Discord' }).click();
  await expect(page).toHaveURL(settings);
}

test('Team Admin creates, rotates and revokes a scoped service token', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  await signIn(page, 'admin');
  await page.getByLabel('Integration name').fill('Outreach sync rehearsal');
  await page.getByRole('checkbox', { name: 'Import outreach credits' }).check();
  await page.getByRole('button', { name: 'Create token' }).click();
  const displayed = page.getByLabel('Service token');
  await expect(displayed).toHaveValue(/\S+/);
  const original = await displayed.inputValue();
  const api = process.env.API_INTERNAL_URL;
  const headers = (token: string) => ({ authorization: `Bearer ${token}` });
  const report = (token: string) =>
    request.post(`${api}/api/imports/report`, {
      headers: headers(token),
      data: {
        status: 'warning',
        credits: 8,
        pending: 2,
        warnings: 1,
        message: 'Review one sheet row',
      },
    });
  expect(
    (await request.get(`${api}/api/imports/catalog`, { headers: headers(original) })).status(),
  ).toBe(403);
  expect((await report(original)).ok()).toBe(true);
  const card = page.getByRole('region', { name: 'Outreach sync rehearsal' });
  await expect(card.getByText('Active', { exact: true })).toBeVisible();
  await expect(card.getByText('Import outreach credits')).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss token' }).click();

  await page.reload();
  await expect(displayed).toHaveCount(0);
  await expect(card.getByText('Sync needs review')).toBeVisible();
  await expect(card.getByText('Review one sheet row')).toBeVisible();
  const listed = await page.request.get(tokens);
  expect(listed.ok()).toBe(true);
  expect(await listed.text()).not.toContain(original);

  await card.getByRole('button', { name: 'Rotate token' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Rotate token' }).click();
  await expect(displayed).toHaveValue(/\S+/);
  const rotated = await displayed.inputValue();
  expect(rotated === original).toBe(false);
  expect((await report(original)).status()).toBe(401);
  expect((await report(rotated)).ok()).toBe(true);
  await page.getByRole('button', { name: 'Dismiss token' }).click();

  await card.getByRole('button', { name: 'Revoke token' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke token' }).click();
  await expect(card.getByText('Revoked', { exact: true })).toBeVisible();
  expect((await report(rotated)).status()).toBe(401);
  await expect(card.getByRole('button', { name: 'Rotate token' })).toHaveCount(0);

  const mentor = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(mentor, 'mentor');
    await expect(mentor.getByText('Only Team Admins can manage integration tokens.')).toBeVisible();
    await expect(mentor.getByRole('button', { name: 'Create token' })).toHaveCount(0);
    expect((await mentor.request.get(tokens)).status()).toBe(403);
  } finally {
    await mentor.close();
  }
});
