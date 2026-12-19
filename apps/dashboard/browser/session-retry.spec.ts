import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('keeps a member on the events page when the session API recovers during render', async ({
  page,
  context,
}) => {
  await context.addCookies([
    {
      name: 'better-auth.session_token',
      value: `member-after-restart-${randomUUID()}`,
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  const response = await page.goto('/events');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL('/events');
  await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'List', exact: true })).toBeVisible();
});

test('a due session renews through the browser and stores the HttpOnly cookie', async ({
  page,
  context,
}) => {
  const name = 'better-auth.session_token';
  await context.addCookies([
    { name, value: 'renewal-due', domain: '127.0.0.1', path: '/', httpOnly: true },
  ]);
  const renewed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/auth/get-session' &&
      response.request().method() === 'POST',
  );
  await page.goto('/profile');
  expect((await renewed).status()).toBe(200);
  await expect
    .poll(async () => (await context.cookies()).find((cookie) => cookie.name === name))
    .toMatchObject({
      value: 'member',
      httpOnly: true,
      sameSite: 'Lax',
    });
});
