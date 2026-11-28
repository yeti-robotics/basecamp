import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';

async function signIn(page: Page, identity: 'mentor' | 'new-student', returnTo = '/') {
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
  await filters.getByLabel('Status').selectOption({ label: 'Signed in' });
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
  await page.getByLabel('End time').fill('2025-01-15T21:00');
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
