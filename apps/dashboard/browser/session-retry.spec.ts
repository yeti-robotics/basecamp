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
