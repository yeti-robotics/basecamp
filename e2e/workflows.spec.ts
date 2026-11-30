import { readFile } from 'node:fs/promises';
import { devices, expect, type Page, test } from '@playwright/test';

async function signIn(
  page: Page,
  identity: 'mentor' | 'new-student' | 'mobile-student' | 'admin',
  returnTo = '/',
) {
  // Only the external consent screen is simulated. Better Auth supplies the state
  // and redirect URI and handles the real callback through the dashboard proxy.
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:43170') return route.continue();
    if (url.origin === 'https://discord.com' && url.pathname === '/api/oauth2/authorize') {
      const callback = new URL(url.searchParams.get('redirect_uri')!);
      expect(callback.href).toBe('http://127.0.0.1:43170/api/auth/callback/discord');
      const state = url.searchParams.get('state');
      expect(state).toBeTruthy();
      callback.searchParams.set('state', state!);
      callback.searchParams.set('code', identity);
      return route.fulfill({ status: 302, headers: { location: callback.href } });
    }
    return route.abort();
  });
  await page.goto(`/auth?redirect=${encodeURIComponent(returnTo)}`);
  await page.getByRole('button', { name: 'Sign in with Discord' }).click();
  await expect(page).toHaveURL(returnTo);
}

test('a mentor downloads every matching attendance row, including the one beyond the table', async ({
  page,
}) => {
  await signIn(page, 'mentor');
  await page.getByRole('link', { name: 'Attendance', exact: true }).click();
  const filters = page.getByRole('form', { name: 'Filter attendance records' });
  await filters.getByLabel('Member').fill('Export Student');
  await filters.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Signed in', exact: true }).click();
  await filters.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('link', { name: 'Clear' })).toBeVisible();
  await expect(page.getByText(/Showing the 200 most recent matches/)).toBeVisible();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export attendance CSV' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('attendance-records.csv');
  const csv = await readFile(await download.path(), 'utf8');
  // These synthetic cells contain no commas, newlines or embedded quotes.
  const [header, ...rows] = csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(',').map((cell) => cell.replace(/^"|"$/g, '')));
  expect(header).toEqual([
    'Member',
    'Event',
    'Category',
    'Status',
    'Check In (UTC)',
    'Check Out (UTC)',
    'Recorded Hours',
    'Session Open',
    'Edited',
  ]);
  expect(rows).toHaveLength(201);
  expect(rows.every((row) => row[0] === 'Export Student' && row[3] === 'normal')).toBe(true);
  expect(new Set(rows.map((row) => row[4])).size).toBe(201);
  expect(rows).toContainEqual([
    'Export Student',
    '',
    'meeting',
    'normal',
    '2025-01-15T12:00:00.000Z',
    '2025-01-15T13:00:00.000Z',
    '1',
    'No',
    'No',
  ]);
});

test('a mentor corrects attendance and can read the reason and change after reloading', async ({
  page,
}) => {
  await signIn(page, 'mentor');
  await page.getByRole('link', { name: 'Attendance', exact: true }).click();
  const row = page.getByRole('row', { name: /Correction Student/ });
  await row.getByRole('button', { name: 'Edit record for Correction Student' }).click();
  await page.getByLabel('End time').fill('21:00');
  await page.getByLabel('Reason').fill('Verified late checkout with the meeting lead');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(row.getByRole('cell', { name: '2.00', exact: true })).toBeVisible();
  await page.reload();
  await expect(row.getByRole('cell', { name: '2.00', exact: true })).toBeVisible();
  await expect(row.getByText('Edited')).toBeVisible();
  await row.getByRole('button', { name: 'History for Correction Student' }).click();
  const history = page
    .getByRole('listitem')
    .filter({ hasText: 'Verified late checkout with the meeting lead' });
  await expect(history).toContainText('Edited by Fixture Mentor');
  await expect(history).toContainText(/End:.*3:00 PM.*4:00 PM/);
});

test('first sign-in adds an active Rookie Student to the mentor’s roster', async ({
  browser,
  baseURL,
  page,
}) => {
  const newcomer = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    // The dashboard profile and roster reads can also enroll a member. Return
    // directly to the protected report to observe just the sign-in enrollment.
    await signIn(newcomer, 'new-student', '/api/attendance/records/export');
    await expect(newcomer.locator('body')).toContainText(
      'Only active mentors and Team Admins can manage attendance',
    );
  } finally {
    await newcomer.close();
  }

  await signIn(page, 'mentor');
  await page.getByRole('link', { name: 'Roster', exact: true }).click();
  const member = page
    .getByRole('row')
    .filter({ has: page.getByText('New Student', { exact: true }) });
  for (const assignment of ['Student', 'Rookie', 'Active']) {
    await expect(member.getByRole('cell', { name: assignment, exact: true })).toBeVisible();
  }
});

test('a student completes onboarding and facility attendance on a phone', async ({
  browser,
  baseURL,
  page: display,
}) => {
  await display.goto('/attendance/display');
  await display.getByLabel('Display password').fill('fixture');
  await display.getByRole('button', { name: 'Unlock display' }).click();
  const displayedCode = display.locator('[aria-live="polite"]').filter({ hasText: /^\d{4}$/ });
  await expect(displayedCode).toBeVisible();

  const student = await browser.newPage({
    ...devices['Pixel 7'],
    baseURL,
    serviceWorkers: 'block',
  });
  try {
    await signIn(student, 'mobile-student');
    await student.getByLabel('Preferred name').fill('Mobile Rookie');
    await student.getByRole('button', { name: 'Save and continue' }).click();
    await expect(student.getByText(/You are currently checked out/)).toBeVisible();
    expect(await student.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await student.evaluate(() => window.innerWidth),
    );

    for (const [action, confirmation] of [
      ['Check in', 'You checked in.'],
      ['Check out', 'You checked out.'],
    ]) {
      await expect(display.getByText(/New code in (?:[5-9]|[1-9]\d+)s/)).toBeVisible();
      await student.getByLabel('Attendance code').fill(await displayedCode.innerText());
      await student.getByRole('button', { name: action, exact: true }).click();
      await expect(student.getByText(confirmation)).toBeVisible();
    }
    await student.reload();
    await expect(student.getByText(/You are currently checked out/)).toBeVisible();

    await student.goto('/events');
    await expect(student.getByRole('button', { name: 'Calendar' })).toBeVisible();
    await student.getByRole('button', { name: 'Event list' }).click();
    await expect(student.getByRole('button', { name: 'Add event' })).toHaveCount(0);
    expect((await student.request.get('/api/attendance/records/export')).status()).toBe(403);
  } finally {
    await student.close();
  }
});

test('a Team Admin can schedule, edit, and cancel a meeting', async ({ page }) => {
  await signIn(page, 'admin');
  await page.getByRole('link', { name: 'Events', exact: true }).click();
  await page.getByRole('button', { name: 'Event list' }).click();
  await page.getByRole('button', { name: 'Add event' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Browser test meeting');
  await page.getByLabel('Location').fill('Practice room');
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 10);
  for (const field of ['Start', 'End']) {
    await page.getByRole('button', { name: `${field} date`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: `${field} date calendar` });
    await dialog.getByRole('button', { name: 'Go to the Next Month' }).click();
    await dialog.locator(`[data-day="${date}"]:not([data-outside]) button`).click();
  }
  await page.getByLabel('Start time').fill('23:58');
  await page.getByLabel('End time').fill('23:59');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByText('Browser test meeting', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Location').fill('Updated practice room');
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.getByText('Updated practice room', { exact: true })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Cancel event' }).click();
  const pastEvents = page.getByRole('region', { name: 'Past and cancelled events' });
  await expect(pastEvents.getByText('Browser test meeting', { exact: true })).toBeVisible();
  await expect(pastEvents.getByText('Cancelled', { exact: true })).toBeVisible();
});
