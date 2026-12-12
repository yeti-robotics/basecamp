import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { devices, expect, type Page, test } from '@playwright/test';

async function signIn(
  page: Page,
  identity:
    | 'mentor'
    | 'new-student'
    | 'mobile-student'
    | 'admin'
    | 'credit-student'
    | 'progress-leader',
  { returnTo = '/', landingPage = returnTo }: { returnTo?: string; landingPage?: string } = {},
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
  await expect(page).toHaveURL(landingPage);
}

async function openDashboardPage(page: Page, name: string) {
  await expect(page.getByRole('button', { name: 'Toggle navigation' })).toBeEnabled();
  await page
    .getByRole('navigation', { name: 'Dashboard' })
    .getByRole('link', { name, exact: true })
    .click();
}

async function openMobileNavigation(page: Page) {
  const toggle = page.getByRole('button', { name: 'Toggle navigation' });
  await expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
  await toggle.click();
  return page.getByRole('dialog', { name: 'Basecamp navigation' });
}

function storedSessionCookie(token: 'rollover-fixture' | 'suspended-fixture', url: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('Start the browser suite with pnpm test:e2e.');
  const signature = createHmac('sha256', secret).update(token).digest('base64');
  return {
    name: 'better-auth.session_token',
    value: encodeURIComponent(`${token}.${signature}`),
    url,
  };
}

test('an existing session enrolls on the dashboard only when viewing as yourself', async ({
  page,
  browser,
  baseURL,
}) => {
  const student = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    for (const path of ['/api/events', '/api/roster/profile']) {
      expect((await student.request.get(path)).status()).toBe(401);
    }
    await student.context().addCookies([storedSessionCookie('suspended-fixture', baseURL!)]);
    const suspendedSession = await student.request.get('/api/auth/get-session');
    expect(await suspendedSession.json()).toMatchObject({ user: { id: 'suspended-session' } });
    for (const path of ['/api/events', '/api/roster/profile']) {
      expect((await student.request.get(path)).status()).toBe(401);
    }

    await signIn(page, 'mentor', { returnTo: '/roster' });
    const rosterRow = page.getByRole('row', { name: /Rollover Student/ });
    await expect(rosterRow).toHaveCount(0);
    await student.context().addCookies([storedSessionCookie('rollover-fixture', baseURL!)]);
    expect((await student.request.get('/api/events')).status()).toBe(200);
    await page.reload();
    await expect(page.getByRole('row', { name: /Fixture Mentor/ })).toBeVisible();
    await expect(rosterRow).toHaveCount(0);

    const impersonate = await page.request.post('/api/auth/admin/impersonate-user', {
      headers: { origin: baseURL! },
      data: { userId: 'rollover-student' },
    });
    expect(impersonate.ok()).toBe(true);
    await page.goto('/');
    const banner = page.getByRole('region', { name: 'Impersonation' });
    await expect(banner).toContainText('Viewing as Rollover Student');
    await expect(page.getByRole('heading', { name: 'Welcome back, Rollover' })).toBeVisible();
    await banner.getByRole('button', { name: 'Stop impersonating' }).click();
    await expect(page).toHaveURL('/roster');
    await expect(page.getByRole('row', { name: /Fixture Mentor/ })).toBeVisible();
    await expect(rosterRow).toHaveCount(0);

    await student.goto('/');
    await expect(student.getByRole('heading', { name: 'Welcome back, Rollover' })).toBeVisible();
    await page.reload();
    await expect(rosterRow).toHaveCount(1);
    const first = await student.request.get('/api/roster/me');
    expect(first.status()).toBe(200);
    const membership = await first.json();
    expect(membership).toMatchObject({
      userId: 'rollover-student',
      role: 'student',
      studentExperience: 'rookie',
      state: 'active',
    });
    await student.reload();
    const repeat = await student.request.get('/api/roster/me');
    expect(repeat.status()).toBe(200);
    expect(await repeat.json()).toEqual(membership);
    await page.reload();
    await expect(rosterRow).toHaveCount(1);
  } finally {
    await student.close();
  }
});

test('an approved maintainer can view the dashboard as a student and switch back', async ({
  page,
  browser,
  baseURL,
}) => {
  const unapproved = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(unapproved, 'admin', { returnTo: '/roster' });
    await expect(unapproved.getByRole('button', { name: /View as user/ })).toHaveCount(0);
    const denied = await unapproved.request.post('/api/auth/admin/impersonate-user', {
      headers: { origin: baseURL! },
      data: { userId: 'credit-student' },
    });
    expect(denied.status()).toBe(403);
  } finally {
    await unapproved.close();
  }

  await signIn(page, 'mentor', { returnTo: '/roster' });
  const target = page.getByRole('row', { name: /Credit Student/ });
  await target.getByRole('button', { name: 'View as user: Credit Student' }).click();
  await expect(page).toHaveURL('/');
  const banner = page.getByRole('region', { name: 'Impersonation' });
  await expect(banner).toContainText('Viewing as Credit Student');
  await expect(page.getByRole('heading', { name: 'Welcome back, Credit' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Attendance', exact: true })).toHaveCount(0);

  await page.goto('/roster');
  await expect(page.getByText('Your current membership')).toBeVisible();
  await expect(banner).toContainText('Viewing as Credit Student');
  await page.reload();
  await expect(banner).toBeVisible();

  await banner.getByRole('button', { name: 'Stop impersonating' }).click();
  await expect(page).toHaveURL('/roster');
  await expect(banner).toHaveCount(0);
  await expect(page.locator('[data-slot=sidebar-footer]')).toContainText('Fixture Mentor');
  await expect(target.getByRole('button', { name: 'View as user: Credit Student' })).toBeVisible();
});

test('a mentor downloads every matching attendance row, including the one beyond the table', async ({
  page,
}) => {
  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Attendance');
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
  await openDashboardPage(page, 'Attendance');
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
    await signIn(newcomer, 'new-student', { returnTo: '/api/attendance/records/export' });
    await expect(newcomer.locator('body')).toContainText(
      'Only active mentors and Team Admins can manage attendance',
    );
  } finally {
    await newcomer.close();
  }

  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Roster');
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
    await signIn(student, 'mobile-student', { landingPage: '/onboarding' });
    await expect(student.getByRole('button', { name: 'Toggle navigation' })).toHaveCount(0);
    const first = student.getByLabel('First name');
    const last = student.getByLabel('Last name');
    await first.fill('Mobile');
    await student.getByRole('button', { name: 'Save and continue' }).click();
    await expect(last).toBeFocused();
    await last.fill('Rookie');
    await student.getByRole('button', { name: 'Save and continue' }).click();
    const navigation = await openMobileNavigation(student);
    await navigation.getByRole('link', { name: 'My attendance' }).click();
    await expect(student.getByRole('heading', { name: 'My attendance' })).toBeVisible();
    await expect(student.getByText('Not signed in', { exact: true })).toBeVisible();
    expect(await student.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await student.evaluate(() => window.innerWidth),
    );

    for (const [action, confirmation] of [
      ['Sign in', 'You signed in.'],
      ['Sign out', 'You signed out.'],
    ]) {
      await expect(display.getByText(/New code in (?:[5-9]|[1-9]\d+)s/)).toBeVisible();
      await student.getByLabel('Facility code').fill(await displayedCode.innerText());
      await student.getByRole('button', { name: action, exact: true }).click();
      await expect(student.getByText(confirmation)).toBeVisible();
    }
    await student.reload();
    await expect(student.getByText('Not signed in', { exact: true })).toBeVisible();

    await student
      .context()
      .addCookies([
        { name: 'e2e-fail-attendance-overview', value: '1', url: 'http://127.0.0.1:43170' },
      ]);
    await student.reload();
    await expect(
      student.getByRole('main').getByText(/Your hours are temporarily unavailable/),
    ).toBeVisible();
    for (const [action, confirmation] of [
      ['Sign in', 'You signed in.'],
      ['Sign out', 'You signed out.'],
    ]) {
      await expect(display.getByText(/New code in (?:[5-9]|[1-9]\d+)s/)).toBeVisible();
      await student.getByLabel('Facility code').fill(await displayedCode.innerText());
      await student.getByRole('button', { name: action, exact: true }).click();
      await expect(student.getByText(confirmation)).toBeVisible();
    }

    await student.goto('/events');
    await expect(student.getByRole('button', { name: 'Month', exact: true })).toBeVisible();
    await expect(student.getByRole('button', { name: 'Add event' })).toHaveCount(0);
    await student.getByRole('button', { name: 'List', exact: true }).click();
    await expect(student.getByRole('button', { name: 'Add event' })).toHaveCount(0);
    expect((await student.request.get('/api/attendance/records/export')).status()).toBe(403);
  } finally {
    await student.close();
  }
});

test('a Team Admin can schedule from the mobile calendar, then edit and cancel a meeting', async ({
  page,
}) => {
  await page.setViewportSize(devices['iPhone 13'].viewport);
  await signIn(page, 'admin');
  const drawer = await openMobileNavigation(page);
  await drawer.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Team calendar' })).toBeVisible();
  await page.getByRole('button', { name: 'Add event' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Browser test meeting');
  await page.getByLabel('Location').fill('Practice room');
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 10);
  for (const field of ['Start', 'End']) {
    const trigger = page.getByRole('button', { name: `${field} date`, exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: `${field} date calendar` });
    await dialog.getByRole('button', { name: 'Go to the Next Month' }).click();
    await dialog.locator(`[data-day="${date}"]:not([data-outside]) button`).click();
    // Finish the closing animation and focus restoration before opening the next picker.
    await expect(trigger).toBeFocused();
  }
  await page.getByLabel('Start time').fill('23:58');
  await page.getByLabel('End time').fill('23:59');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByRole('button', { name: 'Create event' })).toBeHidden();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByText('Browser test meeting', { exact: true })).toBeVisible();
  const scheduled = page.locator('[data-slot=card]').filter({ hasText: 'Browser test meeting' });
  await scheduled.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Location').fill('Updated practice room');
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.getByText('Updated practice room', { exact: true })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await scheduled.getByRole('button', { name: 'Cancel event' }).click();
  const pastEvents = page.getByRole('region', { name: 'Past and cancelled events' });
  await expect(pastEvents.getByText('Browser test meeting', { exact: true })).toBeVisible();
  await expect(pastEvents.getByText('Cancelled', { exact: true })).toBeVisible();
});

test('a Team Admin previews and publishes a season meeting schedule', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'admin', { returnTo: '/events' });
  const first = new Date();
  // Start on a Tuesday near the end of next month, so the calendar has to navigate.
  first.setUTCMonth(first.getUTCMonth() + 2, 0);
  first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 5) % 7) - 7);
  const day = (offset: number) => {
    const date = new Date(first);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  await page.getByRole('button', { name: 'More event actions' }).click();
  await page.getByRole('menuitem', { name: 'Schedule recurring meetings' }).click();
  await page.getByLabel('Meeting name').fill('Team practice');
  await page.getByLabel('Location').fill('Workshop');
  const fall = page.getByRole('group', { name: 'Schedule period 1', exact: true });
  await fall.getByLabel('First date').fill(day(0));
  await fall.getByLabel('Last date').fill(day(8));
  const tuesday = fall.getByRole('checkbox', { name: 'Tuesday' });
  await tuesday.press('Space');
  await expect(tuesday).toBeChecked();
  await fall.getByLabel('Start time (ET)').fill('18:00');
  await fall.getByLabel('End time (ET)').fill('21:00');
  await fall.getByRole('button', { name: 'Add weekly time' }).click();
  const saturday = fall.getByRole('group', { name: 'Weekly time 2' });
  await saturday.getByRole('checkbox', { name: 'Saturday' }).check();
  await saturday.getByLabel('Start time (ET)').fill('10:00');
  await saturday.getByLabel('End time (ET)').fill('14:00');

  await page.getByRole('button', { name: 'Add schedule period' }).click();
  const build = page.getByRole('group', { name: 'Schedule period 2', exact: true });
  await build.getByLabel('First date').fill(day(9));
  await build.getByLabel('Last date').fill(day(15));
  await build.getByRole('checkbox', { name: 'Thursday' }).check();
  await build.getByLabel('Start time (ET)').fill('17:00');
  await build.getByLabel('End time (ET)').fill('20:00');

  await page.getByRole('button', { name: 'Add break' }).click();
  const skip = page.getByRole('group', { name: 'Break 1', exact: true });
  await skip.getByLabel('Break name').fill('Winter break');
  await skip.getByLabel('First date').fill(day(6));
  await skip.getByLabel('Last date').fill(day(9));
  await page.setViewportSize(devices['iPhone 13'].viewport);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole('button', { name: 'Preview schedule' }).click();
  // The only Thursday in the second period falls inside the break.
  await expect(page.getByRole('main').getByRole('alert')).toContainText(/period 2.*break/i);
  await build.getByLabel('Last date').fill(day(16));
  await page.getByRole('button', { name: 'Preview schedule' }).click();
  await expect(page.getByRole('heading', { name: 'Review meeting dates' })).toBeFocused();
  await expect(page.getByText('Winter break', { exact: true })).toBeVisible();
  await expect(page.getByText('5:00 PM – 8:00 PM', { exact: true })).toBeVisible();
  await expect(page.getByText('10:00 AM – 2:00 PM', { exact: true })).toBeVisible();
  const before = await page.request.get('/api/events');
  expect(await before.json()).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'Team practice' })]),
  );
  await page.setViewportSize(devices['iPhone 13'].viewport);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Edit schedule' }).click();
  await expect(page.getByLabel('Meeting name')).toHaveValue('Team practice');
  await expect(
    page.getByRole('group', { name: 'Break 1', exact: true }).getByLabel('Break name'),
  ).toHaveValue('Winter break');
  await page.getByRole('button', { name: 'Preview schedule' }).click();
  const publishing = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === '/api/events/recurring' && request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'Publish 3 meetings' }).click();
  await expect(page.getByRole('heading', { name: '3 meetings published' })).toBeFocused();
  const schedule = (await publishing).postDataJSON();
  const retry = await page.request.post('/api/events/recurring', { data: schedule });
  expect(retry.status()).toBe(201);
  expect(await retry.json()).toEqual({ published: 0, alreadyScheduled: 3 });
  const mentor = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(mentor, 'mentor', { returnTo: '/events' });
    await expect(mentor.getByRole('button', { name: 'More event actions' })).toBeHidden();
    for (const path of ['/api/events/recurring/preview', '/api/events/recurring']) {
      expect((await mentor.request.post(path, { data: schedule })).status()).toBe(403);
    }
  } finally {
    await mentor.close();
  }
  await page.getByRole('link', { name: 'View calendar' }).click();
  const month = first.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  await expect(
    page.getByRole('button', { name: `${month} day ${first.getUTCDate()}`, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const upcoming = page.getByRole('region', { name: 'Upcoming events' });
  await expect(upcoming.getByText('Team practice', { exact: true })).toHaveCount(3);
  const after = await page.request.get('/api/events');
  const meetings = (await after.json()).filter(
    (event: { name: string }) => event.name === 'Team practice',
  );
  expect(meetings).toEqual([
    expect.objectContaining({
      startsAt: expect.stringMatching(`^${day(0)}T`),
      eventType: 'meeting',
      hourCategory: 'meeting',
    }),
    expect.objectContaining({
      startsAt: expect.stringMatching(`^${day(4)}T`),
      eventType: 'meeting',
      hourCategory: 'meeting',
    }),
    expect.objectContaining({
      startsAt: expect.stringMatching(`^${day(16)}T`),
      eventType: 'meeting',
      hourCategory: 'meeting',
    }),
  ]);
});

test('outreach signups enforce permissions and serialize the last available spot', async ({
  browser,
  baseURL,
  page,
}) => {
  await signIn(page, 'mentor');
  const start = new Date(Date.now() + 48 * 3_600_000);
  const opportunity = {
    name: 'Community demo',
    location: 'Library',
    description: 'Demonstrate the robot',
    startsAt: start.toISOString(),
    endsAt: new Date(+start + 3_600_000).toISOString(),
    registrationClosesAt: start.toISOString(),
    capacity: 1,
    supervisorUserId: 'mentor',
  };
  const created = await page.request.post('/api/outreach', { data: opportunity });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = await created.json();
  const first = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  const second = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(first, 'mobile-student', { returnTo: '/api/events' });
    await signIn(second, 'new-student', { returnTo: '/onboarding' });
    expect((await first.request.post('/api/outreach', { data: opportunity })).status()).toBe(403);
    expect((await first.request.get(`/api/outreach/${id}/participants`)).status()).toBe(403);
    const results = await Promise.all(
      [first, second].map((student) => student.request.post(`/api/outreach/${id}/register`)),
    );
    expect(results.map((result) => result.status()).sort()).toEqual([201, 409]);
    const [winner, waiting] = results[0]?.ok() ? [first, second] : [second, first];
    expect((await winner.request.post(`/api/outreach/${id}/register`)).ok()).toBe(true);
    const roster = await page.request.get(`/api/outreach/${id}/participants`);
    expect(await roster.json()).toHaveLength(1);
    expect((await winner.request.post(`/api/outreach/${id}/withdraw`)).status()).toBe(409);
    expect((await waiting.request.post(`/api/outreach/${id}/register`)).status()).toBe(409);
    const listing = await waiting.request.get('/api/outreach');
    expect((await listing.json()).opportunities).toContainEqual(
      expect.objectContaining({ id, capacity: 1, registeredCount: 1 }),
    );
    const calendar = await waiting.request.get('/api/events');
    expect(await calendar.json()).toContainEqual(
      expect.objectContaining({ id, name: 'Community demo', eventType: 'outreach' }),
    );
    expect((await page.request.post(`/api/outreach/${id}/cancel`)).ok()).toBe(true);
    expect((await winner.request.post(`/api/outreach/${id}/register`)).status()).toBe(409);
  } finally {
    await first.close();
    await second.close();
  }
});

test('an outreach spot transfers only when the named replacement accepts', async ({
  browser,
  baseURL,
  page,
}) => {
  await signIn(page, 'mentor');
  const start = Date.now() + 72 * 3_600_000;
  const opportunity = {
    name: 'Library outreach swap',
    location: 'Library',
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 3_600_000).toISOString(),
    registrationClosesAt: new Date(start - 3_600_000).toISOString(),
    capacity: 1,
  };
  const created = await page.request.post('/api/outreach', { data: opportunity });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = await created.json();
  const outgoing = await browser.newPage({ baseURL });
  const incoming = await browser.newPage({ baseURL });
  try {
    await signIn(outgoing, 'mobile-student', { returnTo: '/api/events' });
    await outgoing.goto('/outreach');
    if (new URL(outgoing.url()).pathname === '/onboarding') {
      await outgoing.getByLabel('First name').fill('Mobile');
      await outgoing.getByRole('button', { name: 'Save and continue' }).click();
      await outgoing.getByLabel('Last name').fill('Rookie');
      await outgoing.getByRole('button', { name: 'Save and continue' }).click();
      await expect(outgoing).toHaveURL('/');
      await openDashboardPage(outgoing, 'Outreach');
    }
    await signIn(incoming, 'credit-student', { returnTo: '/outreach' });
    const outgoingEvent = outgoing.getByRole('article', { name: 'Library outreach swap' });
    const incomingEvent = incoming.getByRole('article', { name: 'Library outreach swap' });
    await outgoingEvent.getByRole('button', { name: 'Sign up' }).click();
    const requestSwap = async () => {
      await outgoingEvent.getByRole('button', { name: 'Request swap' }).click();
      await outgoingEvent.getByLabel('Replacement').selectOption({ label: 'Credit Student' });
      await outgoingEvent.getByRole('button', { name: 'Send swap request' }).click();
      await expect(outgoingEvent.getByText('Waiting for Credit Student to accept.')).toBeVisible();
      await expect(outgoingEvent.getByText('Registered', { exact: true })).toBeVisible();
      await incoming.reload();
      await expect(incomingEvent.getByRole('button', { name: 'Accept swap' })).toBeVisible();
    };
    await requestSwap();
    await incomingEvent.getByRole('button', { name: 'Decline swap' }).click();
    await expect(incomingEvent.getByText('Swap declined')).toBeVisible();
    await outgoing.reload();
    await expect(outgoingEvent.getByText('Swap declined')).toBeVisible();
    const closed = await page.request.put(`/api/outreach/${id}`, {
      data: { ...opportunity, registrationClosesAt: new Date(Date.now() - 60_000).toISOString() },
    });
    expect(closed.ok(), await closed.text()).toBe(true);
    await requestSwap();
    const listing = await (await outgoing.request.get('/api/outreach')).json();
    const swap = listing.swaps.find(
      (item: { eventId: number; status: string }) =>
        item.eventId === id && item.status === 'pending',
    );
    const pendingRoster = await (await page.request.get(`/api/outreach/${id}/participants`)).json();
    expect(pendingRoster).toHaveLength(1);
    expect(pendingRoster[0].withdrawnAt).toBeNull();
    const outgoingId: string = pendingRoster[0].userId;
    const accept = `/api/outreach/${id}/swaps/${swap.id}/accept`;
    expect((await outgoing.request.post(accept)).status()).toBe(403);
    expect((await page.request.post(accept)).status()).toBe(403);
    expect(
      (
        await page.request.post(
          `/api/outreach/${id}/participants/${encodeURIComponent(outgoingId)}`,
          {
            data: { registered: false },
          },
        )
      ).status(),
    ).toBe(409);
    await incomingEvent.getByRole('button', { name: 'Accept swap' }).click();
    await expect(incomingEvent.getByText('Registered', { exact: true })).toBeVisible();
    await expect(incomingEvent.getByText('0 of 1 spots available')).toBeVisible();
    expect((await incoming.request.post(accept)).status()).toBe(409);
    await outgoing.reload();
    await expect(outgoingEvent.getByText('Swap accepted')).toBeVisible();
    await expect(outgoingEvent.getByText('Registered', { exact: true })).toHaveCount(0);
    const roster = await (await page.request.get(`/api/outreach/${id}/participants`)).json();
    expect(
      roster
        .filter((person: { withdrawnAt: string | null }) => !person.withdrawnAt)
        .map((person: { userId: string }) => person.userId),
    ).toEqual(['credit-student']);

    // A cancellation and an acceptance of the same request can race. Exactly one wins.
    const reverse = await incoming.request.post(`/api/outreach/${id}/swaps`, {
      data: { incomingUserId: outgoingId },
    });
    expect(reverse.status(), await reverse.text()).toBe(201);
    const { id: reverseId } = await reverse.json();
    const reversePath = `/api/outreach/${id}/swaps/${reverseId}`;
    const [accepted, cancelled] = await Promise.all([
      outgoing.request.post(`${reversePath}/accept`),
      incoming.request.post(`${reversePath}/cancel`),
    ]);
    expect([accepted.status(), cancelled.status()].sort()).toEqual([201, 409]);
    const finalRoster = await (await page.request.get(`/api/outreach/${id}/participants`)).json();
    expect(
      finalRoster
        .filter((person: { withdrawnAt: string | null }) => !person.withdrawnAt)
        .map((person: { userId: string }) => person.userId),
    ).toEqual([accepted.ok() ? outgoingId : 'credit-student']);
  } finally {
    await outgoing.close();
    await incoming.close();
  }
});

test('outreach credit is explicit, idempotent, correctable and counted in season progress', async ({
  browser,
  baseURL,
  page,
}) => {
  await signIn(page, 'mentor');
  const student = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(student, 'credit-student');
    const listing = await student.request.get('/api/outreach');
    const result = await listing.json();
    const event = result.opportunities.find(
      (item: { name: string }) => item.name === 'Completed outreach demo',
    );
    expect(event.creditedHours).toBe(0);
    const overview = `${process.env.API_INTERNAL_URL}/api/attendance/overview`;
    const before = await (await student.request.get(overview)).json();
    expect(before.hours.outreach).toBe(0);
    expect(before.requirements.outreach).toBe(50);
    const path = `/api/outreach/${event.id}/participants/credit-student/credit`;
    const start = new Date(event.startsAt);
    const credit = {
      checkedInAt: start.toISOString(),
      checkedOutAt: new Date(+start + 3_600_000).toISOString(),
      reason: 'Confirmed by supervising mentor',
    };
    expect((await student.request.post(path, { data: credit })).status()).toBe(403);
    const approvals = await Promise.all([
      page.request.post(path, { data: credit }),
      page.request.post(path, { data: credit }),
    ]);
    const [approved, retry] = await Promise.all(
      approvals.map(async (response) => {
        expect(response.status(), await response.text()).toBe(201);
        return response.json();
      }),
    );
    expect(approved.attendanceId).toBe(retry.attendanceId);
    const fixed = {
      ...credit,
      checkedOutAt: new Date(+start + 7_200_000).toISOString(),
      reason: 'Corrected after verifying departure',
    };
    expect((await page.request.post(path, { data: fixed })).status()).toBe(409);
    expect((await page.request.patch(path, { data: fixed })).status()).toBe(200);
    expect(
      (
        await page.request.patch(`/api/attendance/records/${approved.attendanceId}`, {
          data: fixed,
        })
      ).status(),
    ).toBe(403);
    const history = await (
      await page.request.get(`/api/attendance/records/${approved.attendanceId}/history`)
    ).json();
    expect(history).toEqual([
      expect.objectContaining({ reason: credit.reason, actorName: 'Fixture Mentor' }),
      expect.objectContaining({
        reason: fixed.reason,
        action: 'record_updated',
        actorName: 'Fixture Mentor',
      }),
    ]);
    const after = await (await student.request.get(overview)).json();
    expect(after.hours.outreach).toBe(2);
    const roster = await (await page.request.get(`/api/outreach/${event.id}/participants`)).json();
    expect(roster).toEqual([
      expect.objectContaining({ userId: 'credit-student', creditedHours: 2 }),
    ]);
  } finally {
    await student.close();
  }
});

test('students use the Outreach page on mobile and staff export an approved participant', async ({
  browser,
  baseURL,
  page,
}) => {
  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Outreach');
  await page.getByRole('button', { name: 'Create opportunity' }).click();
  const time = Date.now();
  const local = (offset: number) => new Date(time + offset * 3_600_000).toISOString().slice(0, 16);
  await page.getByLabel('Name', { exact: true }).fill('Outreach UI opportunity');
  await page.getByLabel('Location', { exact: true }).fill('Community center');
  await page.getByLabel('Start', { exact: true }).fill(local(48));
  await page.getByLabel('End', { exact: true }).fill(local(50));
  await page.getByLabel('Registration deadline').fill(local(24));
  await page.getByLabel('Capacity').fill('2');
  await page.getByRole('button', { name: 'Save opportunity' }).click();
  const created = page.getByRole('article').filter({ hasText: 'Outreach UI opportunity' });
  await expect(created).toContainText('Unassigned');
  await created.getByRole('button', { name: 'Actions for Outreach UI opportunity' }).click();
  await page.getByRole('menuitem', { name: 'Edit opportunity' }).click();
  await page.getByLabel('Supervising mentor').selectOption('mentor');
  await page.getByRole('button', { name: 'Save opportunity' }).click();
  await expect(created).toContainText('Fixture Mentor');

  const phone = await browser.newPage({
    ...devices['Pixel 7'],
    baseURL,
    timezoneId: 'UTC',
    serviceWorkers: 'block',
  });
  try {
    await signIn(phone, 'credit-student');
    const drawer = await openMobileNavigation(phone);
    await drawer.getByRole('link', { name: 'Outreach', exact: true }).click();
    const opportunity = phone.getByRole('article').filter({ hasText: 'Outreach UI opportunity' });
    await expect(opportunity).toContainText('Fixture Mentor');
    await expect(opportunity.getByText(/2 of 2 spots/)).toBeVisible();
    await expect(phone.getByRole('button', { name: 'Create opportunity' })).toHaveCount(0);
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await phone.evaluate(() => window.innerWidth),
    );
    await opportunity.getByRole('button', { name: 'Sign up' }).click();
    await expect(opportunity.getByText(/1 of 2 spots/)).toBeVisible();
    await opportunity.getByRole('button', { name: 'Request swap' }).click();
    await expect(opportunity.getByLabel('Replacement')).toBeVisible();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await phone.evaluate(() => window.innerWidth),
    );
  } finally {
    await phone.close();
  }

  await page.getByRole('tab', { name: /Past/ }).click();
  const completed = page.getByRole('article').filter({ hasText: 'Outreach credit UI rehearsal' });
  await completed.getByRole('button', { name: 'Participants', exact: true }).click();
  await completed.getByRole('button', { name: 'Approve hours' }).click();
  await completed.getByLabel('Reason').fill('Verified the demo shift');
  await completed.getByRole('button', { name: 'Save credit' }).click();
  await expect(completed.getByText('2 hours approved')).toBeVisible();
  await completed.getByRole('button', { name: 'Credit history' }).click();
  await expect(completed.getByText(/Verified the demo shift/)).toBeVisible();
  const downloading = page.waitForEvent('download');
  await completed.getByRole('button', { name: 'Export participation CSV' }).click();
  const csv = await readFile(await (await downloading).path(), 'utf8');
  expect(csv).toContain('Outreach credit UI rehearsal');
  expect(csv).toContain('Credit Student');
});

test('Discord bot settings show a disconnect and recovery without reloading', async ({ page }) => {
  let connection: 'connected' | 'connecting' = 'connected';
  await signIn(page, 'admin', { returnTo: '/settings/bot' });
  await page.route('**/api/settings/bot', (route) =>
    route.fulfill({
      json: {
        desiredEnabled: true,
        tokenConfigured: true,
        connection,
        statusMessage: 'Fixture bot',
      },
    }),
  );

  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  connection = 'connecting';
  await expect(page.getByText('Connecting', { exact: true })).toBeVisible();
  connection = 'connected';
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
});

test('a mentor can use nested navigation, the icon rail, and the mobile drawer', async ({
  page,
}) => {
  await signIn(page, 'mentor');

  const toggle = page.getByRole('button', { name: 'Toggle navigation' });
  const nav = page.getByRole('navigation', { name: 'Dashboard' });
  await expect(nav.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Attendance', exact: true })).toBeVisible();
  await expect(nav.getByRole('group', { name: 'Administration' })).toHaveCount(0);

  const membership = nav.getByRole('button', { name: 'Membership', exact: true });
  await membership.click();
  await expect(membership).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('link', { name: 'Roster' })).toHaveCount(0);
  await expect(nav.getByRole('group', { name: 'Team', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Calendar', exact: true })).toBeVisible();

  const search = page.getByRole('searchbox', { name: 'Find a page' });
  await search.fill('Discord');
  await expect(nav.getByRole('status')).toHaveText('No matching pages');
  await search.fill('Outreach');
  await expect(nav.getByRole('link', { name: 'Outreach' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Attendance', exact: true })).toHaveCount(0);
  await search.clear();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(search).toBeHidden();
  await expect(nav.getByRole('link', { name: 'Attendance', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Calendar', exact: true })).toHaveCount(0);
  await membership.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('link', { name: 'Roster' })).toBeVisible();

  await membership.click();
  await page.setViewportSize({ width: 390, height: 844 });
  let drawer = await openMobileNavigation(page);
  const mobileMembership = drawer.getByRole('button', { name: 'Membership', exact: true });
  await expect(mobileMembership).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toggle).toBeFocused();

  drawer = await openMobileNavigation(page);
  await drawer.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
  await expect(drawer).toBeHidden();
  drawer = await openMobileNavigation(page);
  await expect(drawer.getByRole('link', { name: 'Calendar', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

for (const role of ['mentor', 'admin'] as const) {
  test(`a ${role} sees attendance shortfalls by role in Member progress`, async ({ page }) => {
    await signIn(page, role);
    await openDashboardPage(page, 'Member progress');
    await expect(page.getByRole('heading', { name: 'Member progress' })).toBeVisible();
    const leader = page.getByRole('row', { name: /Progress Leader/ });
    await expect(leader.getByText('1.45 h behind')).toBeVisible();
    await expect(leader.getByText('14.45 h', { exact: true })).toBeVisible();
    await expect(page.getByRole('row', { name: /Progress Member/ })).toHaveCount(0);
    await page.getByRole('link', { name: 'All members' }).click();
    await expect(page.getByRole('row', { name: /Progress Member/ })).toContainText('On track');
  });
}

test('a student cannot open the member progress report', async ({ page }) => {
  await signIn(page, 'credit-student');
  await expect(page.getByRole('link', { name: 'Member progress' })).toHaveCount(0);
  expect(
    (await page.request.get('http://127.0.0.1:43171/api/attendance/member-progress')).status(),
  ).toBe(403);
  await page.goto('/reports/member-progress');
  await expect(
    page.getByText('This report is available to mentors and Team Admins.'),
  ).toBeVisible();
  await expect(page.getByText('Progress Leader')).toHaveCount(0);
});

test('a student leader sees the same attendance pace as mentors on their personal dashboard', async ({
  page,
}) => {
  await signIn(page, 'progress-leader');
  const progress = page.getByRole('main');
  await expect(
    progress.getByText('Expected by now: 14.45 hrs for the leadership target. You have 13.00.'),
  ).toBeVisible();
  await expect(progress.getByText('1.45 hrs behind')).toBeVisible();
});

test('a student requests an absence and a Team Admin approves it from Member progress', async ({
  browser,
  page: student,
  baseURL,
}) => {
  await signIn(student, 'progress-leader');
  await openDashboardPage(student, 'My attendance');
  await expect(student.getByRole('heading', { name: 'My attendance' })).toBeVisible();
  await expect(student.getByText('14 h 27 min required to date')).toBeVisible();
  const history = student.getByRole('region', { name: 'Attendance history' });
  await expect(history.getByText('Progress optional build', { exact: true })).toBeVisible();
  await expect(history.getByRole('heading', { level: 3 })).toHaveCount(2);
  await expect(history.getByText('Completed outreach demo', { exact: true })).toHaveCount(0);

  const meeting = student.getByLabel('Meeting', { exact: true });
  await expect(meeting).toBeHidden();
  await student.getByText('Request an absence', { exact: true }).click();
  await expect(meeting).toBeVisible();
  const build = await meeting
    .getByRole('option', { name: /^Progress build ·/ })
    .getAttribute('value');
  await meeting.selectOption(build!);
  await student.getByLabel('Reason').fill('Family commitment');
  await student.getByRole('button', { name: 'Send request' }).click();
  await expect(student.getByText('Pending review', { exact: true })).toBeVisible();
  await expect(student.getByText('14 h 27 min required to date')).toBeVisible();

  const api = 'http://127.0.0.1:43171/api/attendance/absence-requests';
  const { requests } = await (await student.request.get(api)).json();
  expect(requests).toHaveLength(1);
  const [{ id }] = requests;
  expect((await student.request.get(`${api}/pending`)).status()).toBe(403);
  expect(
    (await student.request.patch(`${api}/${id}`, { data: { decision: 'approved' } })).status(),
  ).toBe(403);

  const admin = await browser.newPage({ baseURL });
  try {
    await signIn(admin, 'admin');
    await openDashboardPage(admin, 'Member progress');
    const request = admin.getByRole('listitem').filter({ hasText: 'Family commitment' });
    await expect(request).toContainText('Progress Leader');
    await expect(request).toContainText('1.45 h behind');
    await request.getByRole('button', { name: 'Approve' }).click();
    await expect(request).toHaveCount(0);
    const duplicate = await admin.request.patch(`${api}/${id}`, { data: { decision: 'approved' } });
    expect(duplicate.status()).toBe(409);
    await admin.getByRole('link', { name: 'All members' }).click();
    const leader = admin.getByRole('row', { name: /Progress Leader/ });
    await expect(leader).toContainText('On track');
    await expect(leader.getByText('0 h', { exact: true })).toBeVisible();
  } finally {
    await admin.context().close();
  }

  await student.reload();
  await expect(student.getByText('Approved', { exact: true })).toBeVisible();
  await expect(student.getByText('0 h required to date')).toBeVisible();
});

test('a mentor can decline a request without changing the student’s required hours', async ({
  browser,
  page: student,
  baseURL,
}) => {
  await signIn(student, 'credit-student');
  await openDashboardPage(student, 'My attendance');
  await expect(student.getByText('15 h required to date')).toBeVisible();
  await expect(student.getByText('Family commitment')).toHaveCount(0);
  const meeting = student.getByLabel('Meeting', { exact: true });
  await expect(meeting).toBeHidden();
  await student.getByText('Request an absence', { exact: true }).click();
  await expect(meeting).toBeVisible();
  const build = await meeting
    .getByRole('option', { name: /^Progress build ·/ })
    .getAttribute('value');
  await meeting.selectOption(build!);
  await student.getByLabel('Reason').fill('Scheduling conflict');
  await student.getByRole('button', { name: 'Send request' }).click();
  await expect(student.getByText('Pending review', { exact: true })).toBeVisible();

  const mentor = await browser.newPage({ baseURL });
  try {
    await signIn(mentor, 'mentor');
    await openDashboardPage(mentor, 'Member progress');
    const request = mentor.getByRole('listitem').filter({ hasText: 'Scheduling conflict' });
    await expect(request).toContainText('Credit Student');
    await request.getByRole('button', { name: 'Decline' }).click();
    await expect(request).toHaveCount(0);
  } finally {
    await mentor.context().close();
  }

  await student.reload();
  await expect(student.getByText('Declined', { exact: true })).toBeVisible();
  await expect(student.getByText('15 h required to date')).toBeVisible();
});
