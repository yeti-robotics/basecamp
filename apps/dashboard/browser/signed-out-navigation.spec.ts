import { expect, test } from '@playwright/test';

for (const cookie of ['missing', 'stale'] as const) {
  test(`redirects a visitor with a ${cookie} session cookie without rendering dashboard UI`, async ({
    page,
    context,
  }) => {
    if (cookie === 'stale') {
      await context.addCookies([
        {
          name: 'better-auth.session_token',
          value: 'expired-session',
          domain: '127.0.0.1',
          path: '/',
        },
      ]);
    }

    const renderedDashboard = new Set<string>();
    page.on('console', (message) => {
      if (message.text() === 'Dashboard UI rendered') renderedDashboard.add(page.url());
    });
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (document.querySelector('[aria-label="Dashboard"], [aria-label="Loading dashboard"]')) {
          console.info('Dashboard UI rendered');
          observer.disconnect();
        }
      });
      observer.observe(document, { childList: true, subtree: true });
    });

    await page.goto('/auth');
    await expect(page.getByRole('heading', { name: 'Sign in to your account' })).toBeVisible();
    await page.goto('/attendance/display');
    await expect(page.getByRole('heading', { name: 'Unlock attendance' })).toBeVisible();

    for (const path of ['/', '/events', '/profile', '/onboarding']) {
      const response = await page.goto(path);
      await expect(page).toHaveURL(/\/auth$/);
      await expect(page.getByRole('heading', { name: 'Sign in to your account' })).toBeVisible();
      if (cookie === 'missing') {
        const initialResponse = await response?.request().redirectedFrom()?.response();
        expect(initialResponse?.status()).toBe(307);
      }
      expect([...renderedDashboard]).toEqual([]);
    }
  });
}
