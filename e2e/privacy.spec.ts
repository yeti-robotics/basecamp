import { expect, test } from '@playwright/test';

test('keeps dashboard HTML and API responses out of search results', async ({ page }) => {
  const response = await page.goto('/auth');
  expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow');
  expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  const session = await page.request.get('/api/auth/get-session');
  expect(session.headers()['x-robots-tag']).toBe('noindex, nofollow');
});
