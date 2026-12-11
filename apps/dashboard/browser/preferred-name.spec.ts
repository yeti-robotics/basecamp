import { expect, test } from '@playwright/test';

test('saves onboarding and edited names across reloads after a slow initial load', async ({
  page,
  context,
}) => {
  await context.addCookies([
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
  const name = page.getByRole('textbox', { name: 'Preferred name' });
  const save = page.getByRole('button', { name: 'Save and continue' });
  try {
    await expect(name).toBeVisible();
    await expect(name).not.toBeEditable();
    await expect(page.getByRole('button', { name: 'Loading form…' })).toBeDisabled();
  } finally {
    releaseScripts();
  }

  await name.fill('Sam Rivers');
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
  await expect(page.getByRole('heading', { name: 'Welcome back, Sam.' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back, Sam.' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit name' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit preferred name' });
  const editedName = editor.getByRole('textbox', { name: 'Preferred name' });
  await expect(editedName).toHaveValue('Sam Rivers');
  await editedName.fill('Alex Rivers');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Welcome back, Alex.' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back, Alex.' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit name' }).click();
  await expect(editedName).toHaveValue('Alex Rivers');
});
