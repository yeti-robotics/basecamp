import { expect, test } from '@playwright/test';

test('saves onboarding and edited names across reloads after a slow initial load', async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: 'theme', value: 'dark', domain: '127.0.0.1', path: '/' },
    { name: 'better-auth.session_token', value: 'member', domain: '127.0.0.1', path: '/' },
  ]);

  let releaseScripts = () => {};
  const scriptsReady = new Promise<void>((resolve) => {
    releaseScripts = resolve;
  });
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await scriptsReady;
    await route.continue();
  });

  await page.goto('/profile', { waitUntil: 'commit' });
  const name = page.getByLabel('First name');
  const last = page.getByLabel('Last name');
  const save = page.getByRole('button', { name: 'Save and continue' });
  try {
    await expect(name).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(name).not.toBeEditable();
    await expect(page.getByRole('button', { name: 'Loading form…' })).toBeDisabled();
  } finally {
    releaseScripts();
  }

  await name.fill('Sam');
  await last.fill('de Rivers');
  const savedProfile = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/roster/profile' &&
      response.request().method() === 'PATCH',
  );
  const dashboardDocument = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/' && response.request().isNavigationRequest(),
  );
  await save.click();
  expect((await savedProfile).status()).toBe(200);
  expect((await dashboardDocument).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Welcome, Sam.' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back, Sam.' })).toBeVisible();
  const profile = page.getByRole('link', { name: 'Profile' });
  await profile.click();
  await expect(profile).toHaveAttribute('aria-current', 'page');
  await expect(name).toHaveValue('Sam');
  await expect(last).toHaveValue('de Rivers');
  await name.fill('Alex Marie');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back, Alex Marie.' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back, Alex Marie.' })).toBeVisible();
  await profile.click();
  await expect(name).toHaveValue('Alex Marie');
  await expect(last).toHaveValue('de Rivers');
});
