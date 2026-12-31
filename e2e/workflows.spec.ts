import { fork } from 'node:child_process';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { devices, expect, type Page, test } from '@playwright/test';
import { discordServers } from './fixtures/discord-servers.js';
import { googleSpreadsheetId, type PublishedSheet } from './fixtures/google-sheets.js';

// Playwright's direct API client does not send the browser Origin on empty writes.
const writeOrigin = { headers: { origin: 'http://127.0.0.1:43170' } };

async function signIn(
  page: Page,
  identity:
    | 'bot-student'
    | 'mentor'
    | 'new-student'
    | 'second-server-student'
    | 'outsider'
    | 'uninvited'
    | 'member'
    | 'departed'
    | 'mobile-student'
    | 'admin'
    | 'credit-student'
    | 'progress-leader',
  {
    returnTo = '/',
    landingPage = returnTo,
  }: { returnTo?: string; landingPage?: string | RegExp } = {},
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

test('team branding survives reload and light mode stays personal', async ({ page, browser }) => {
  test.slow();
  await signIn(page, 'admin');
  await openDashboardPage(page, 'Branding');
  await page.getByLabel('Team display name').fill('Test Robotics');
  await page.getByLabel('Primary hex').fill('#591616');
  await page.getByLabel('Secondary hex').fill('#e86d38');
  await expect(page.getByText('Secondary · #e86d38')).toBeVisible();
  const upload = {
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  };
  await page.getByLabel('Team logo').setInputFiles(upload);
  await expect(page.getByRole('button', { name: 'Remove logo' })).toBeVisible();
  const save = page.getByRole('button', { name: 'Save branding' });
  await save.click();
  const home = page.getByRole('link', { name: 'Basecamp home' });
  await expect(home).toContainText('Test Robotics');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await expect(home.locator('img')).toBeVisible();
  const member = await browser.newPage();
  await member.goto('/auth');
  await expect(member.getByText('Test Robotics')).toBeVisible();
  await expect(member.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(member.locator('link[rel="icon"]')).toHaveAttribute('href', /branding/);
  const icon = await member.locator('link[rel="icon"]').getAttribute('href');
  const generated = await member.request.get(icon!);
  expect(generated.headers()['content-type']).toContain('image/png');
  expect((await generated.body()).readUInt32BE(16)).toBe(48);
  await signIn(member, 'mentor');
  await expect(member.getByRole('link', { name: 'Basecamp home' })).toContainText('Test Robotics');
  expect(
    (await member.request.put('/api/access/branding', { ...writeOrigin, data: {} })).status(),
  ).toBe(403);
  await member.close();
  await page.getByLabel('Favicon override').setInputFiles(upload);
  await expect(page.getByRole('button', { name: 'Remove favicon' })).toBeVisible();
  await save.click();
  await expect(save).toBeDisabled();
  await expect(page.locator('link[rel="icon"]')).not.toHaveAttribute('href', icon!);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Remove favicon' })).toBeVisible();
  await expect(home.locator('img')).toBeVisible();
  await page.getByRole('button', { name: 'Restore defaults' }).click();
  await save.click();
  await expect(home).toContainText('YETI Robotics');
});

test('admin page widths stay aligned across settings', async ({ page }) => {
  test.slow();
  await signIn(page, 'admin', { returnTo: '/settings/attendance' });
  const references = new Map<number, { left: number; right: number }>();
  for (const route of ['attendance', 'admission', 'discord', 'google', 'time-zone', 'branding']) {
    if (route !== 'attendance') await page.goto(`/settings/${route}`);
    const panel = page
      .getByRole('main')
      .locator(route === 'time-zone' || route === 'branding' ? 'form' : '[data-slot="card"]')
      .first();
    await expect(panel).toBeVisible();
    for (const width of [1600, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole('navigation', { name: 'Dashboard' })).toBeVisible({
        visible: width === 1600,
      });
      const bounds = await panel.evaluate((element) => {
        const { left, right } = element.getBoundingClientRect();
        return { left, right };
      });
      if (route === 'attendance') references.set(width, bounds);
      expect(bounds, `${route} at ${width}px`).toEqual(references.get(width));
      expect(bounds.right).toBeLessThanOrEqual(width);
    }
  }
});

test('a Team Admin connects Google Sheets, backfills seasons, resyncs, and disconnects', async ({
  page,
}) => {
  const email = 'basecamp-browser@fixture-project.iam.gserviceaccount.com';
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${googleSpreadsheetId}/edit`;
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const credentials = JSON.stringify({
    type: 'service_account',
    client_email: email,
    private_key: privateKey,
  });

  async function sheets(): Promise<PublishedSheet[]> {
    const response = await page.request.get('http://127.0.0.1:43171/e2e/google-sheets');
    expect(response.ok()).toBe(true);
    return response.json();
  }

  await signIn(page, 'admin');
  const navigation = page.getByRole('navigation', { name: 'Dashboard' });
  const integrations = navigation.getByRole('button', { name: 'Integrations', exact: true });
  const discord = navigation.getByRole('link', { name: 'Discord', exact: true });
  const google = navigation.getByRole('link', { name: 'Google', exact: true });
  await expect(integrations).toHaveAttribute('aria-expanded', 'true');
  await expect(discord).toHaveAttribute('href', '/settings/discord');
  await integrations.click();
  await expect(integrations).toHaveAttribute('aria-expanded', 'false');
  await expect(google).toHaveCount(0);
  await integrations.click();
  await google.click();
  await expect(page).toHaveURL('/settings/google');
  await expect(page.getByRole('heading', { name: 'Google Sheets', exact: true })).toBeVisible();
  await expect(
    page.locator('#main-content').getByText('Not connected', { exact: true }),
  ).toBeVisible();
  const originalSheets = await sheets();
  await page.getByLabel('Spreadsheet URL').fill(spreadsheetUrl);
  await page.getByLabel('Service account JSON').setInputFiles({
    name: 'service-account.json',
    mimeType: 'application/json',
    buffer: Buffer.from(credentials),
  });
  await page.getByRole('button', { name: 'Test connection', exact: true }).click();
  await expect(page.getByText('Connection verified.')).toBeVisible();
  expect(await sheets()).toEqual(originalSheets);

  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator('#main-content').getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByText(/\d+ records/)).toBeVisible();
  await expect.poll(sheets).toEqual(
    expect.arrayContaining([
      ...originalSheets,
      expect.objectContaining({
        title: '2001',
        writes: 1,
        rows: [
          ['Member Name', 'Event', 'Date', 'Check In', 'Check Out', 'Session Open', 'Edited'],
          [
            'Alex Smith',
            'Google Sheets historical meeting',
            expect.any(Number),
            expect.any(Number),
            expect.any(Number),
            false,
            false,
          ],
        ],
      }),
      expect.objectContaining({
        writes: 1,
        rows: expect.arrayContaining([expect.arrayContaining(['Progress optional build'])]),
      }),
    ]),
  );
  const firstSync = await sheets();
  expect(firstSync).toHaveLength(originalSheets.length + 2);
  const historical = firstSync.find((sheet) => sheet.title === '2001')!;
  const active = firstSync.find((sheet) =>
    sheet.rows.some((row) => row.includes('Progress optional build')),
  )!;

  await page.reload();
  await expect(page.locator('#main-content').getByText(email, { exact: true })).toBeVisible();
  await expect(page.getByLabel('Service account JSON')).toHaveValue('');
  const response = await page.request.get('/api/integrations/google');
  expect(response.ok()).toBe(true);
  expect(await response.text()).not.toContain('PRIVATE KEY');

  await page.getByRole('button', { name: 'Disable daily sync', exact: true }).click();
  await expect(page.getByText(/Daily sync is off/)).toBeVisible();
  const syncNow = page.getByRole('button', { name: 'Sync now', exact: true });
  await syncNow.click();
  const afterCurrent = firstSync.map((sheet) =>
    sheet.id === active.id ? { ...sheet, writes: 2 } : sheet,
  );
  await expect.poll(sheets).toEqual(afterCurrent);

  await page.getByLabel('Season', { exact: true }).selectOption({ label: '2001' });
  await page.getByRole('button', { name: 'Resync season', exact: true }).click();
  const afterHistorical = afterCurrent.map((sheet) =>
    sheet.id === historical.id ? { ...sheet, writes: 2 } : sheet,
  );
  await expect.poll(sheets).toEqual(afterHistorical);

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(
    page.locator('#main-content').getByText('Not connected', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.locator('#main-content').getByText('Not connected', { exact: true }),
  ).toBeVisible();
  expect(await sheets()).toEqual(afterHistorical);
});

test('a mentor cannot manage the Google Sheets integration', async ({ page }) => {
  await signIn(page, 'mentor');
  const integrations = page.getByRole('button', { name: 'Integrations', exact: true });
  await expect(integrations).toHaveCount(0);
  await page.goto('/settings/google');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Only Team Admins can manage Google Sheets.',
  );

  const endpoint = '/api/integrations/google';
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${googleSpreadsheetId}/edit`;
  expect((await page.request.get(endpoint)).status()).toBe(403);
  expect(
    (await page.request.put(endpoint, { data: { spreadsheetUrl, enabled: true } })).status(),
  ).toBe(403);
  expect((await page.request.post(`${endpoint}/test`, { data: { spreadsheetUrl } })).status()).toBe(
    403,
  );
  expect((await page.request.post(`${endpoint}/sync`, { data: {} })).status()).toBe(403);
  expect((await page.request.delete(endpoint, writeOrigin)).status()).toBe(403);
});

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
    await unapproved.getByRole('button', { name: 'Actions for Credit Student' }).click();
    await expect(unapproved.getByRole('menuitem', { name: /View as user/ })).toHaveCount(0);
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
  const actions = target.getByRole('button', { name: 'Actions for Credit Student' });
  const viewAs = page.getByRole('menuitem', { name: 'View as user: Credit Student' });
  await actions.click();
  await viewAs.click();
  await expect(page).toHaveURL('/');
  const banner = page.getByRole('region', { name: 'Impersonation' });
  await expect(banner).toContainText('Viewing as Credit Student');
  await expect(page.getByRole('heading', { name: 'Welcome back, Credit' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Attendance', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Member progress', exact: true })).toHaveCount(0);

  await page.goto('/roster');
  await expect(page.getByRole('main').getByText('Your current membership')).toBeVisible();
  await expect(banner).toContainText('Viewing as Credit Student');
  await page.reload();
  await expect(banner).toBeVisible();

  await banner.getByRole('button', { name: 'Stop impersonating' }).click();
  await expect(page).toHaveURL('/roster');
  await expect(banner).toHaveCount(0);
  await expect(page.locator('[data-slot=sidebar-footer]')).toContainText('Fixture Mentor');
  await actions.click();
  await expect(viewAs).toBeVisible();
});

test('a signed-in member opens the procurement preview', async ({ page }) => {
  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Procurement');
  await expect(page).toHaveURL('/procurement');
  await expect(page.getByRole('heading', { name: 'Procurement', exact: true })).toBeVisible();
  for (const name of ['Orders', 'Parts', 'Inventory movements']) {
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
});

test('a manufactured part moves from request to inventory', async ({ page }) => {
  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Procurement');
  await page.getByRole('button', { name: 'Add part' }).click();
  await page.getByLabel('Part name').fill('Browser test bracket');
  await page.getByLabel('Part number').fill('BROWSER-BRACKET');
  await page.getByLabel('Source').selectOption('manufactured');
  await page.getByRole('button', { name: 'Create part' }).click();
  await page.getByRole('link', { name: 'Browser test bracket' }).click();
  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.getByLabel('Revision').fill('A');
  await page.getByLabel('Category').fill('Fabrication');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Revision: A')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Revision history' })).toBeVisible();
  await page.getByLabel('Manufacturing status').selectOption('ready');
  await page.getByRole('button', { name: 'Save status' }).click();
  await expect(page.getByText('Current status: ready')).toBeVisible();
  await page.getByLabel('Manufacturing status').selectOption('in_progress');
  await page.getByRole('button', { name: 'Save status' }).click();
  await expect(page.getByText('Current status: in_progress')).toBeVisible();
  await page.getByLabel('Manufacturing status').selectOption('complete');
  await page.getByLabel('Completed quantity').fill('2');
  await page.getByRole('button', { name: 'Save status' }).click();
  await expect(page.getByText('2 on hand')).toBeVisible();
  await expect(page.getByText('Manufacturing completion')).toBeVisible();
});

test('manufacturing completion is authorized and recorded once under concurrent requests', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'mentor');
  const student = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(student, 'mobile-student', { returnTo: '/api/events' });
    const input = {
      name: 'Concurrency bracket',
      partNumber: 'CONCURRENCY-BRACKET',
      source: 'manufactured',
    };
    expect(
      (
        await student.request.post('/api/procurement/parts', { ...writeOrigin, data: input })
      ).status(),
    ).toBe(403);
    const created = await page.request.post('/api/procurement/parts', {
      ...writeOrigin,
      data: input,
    });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = await created.json();
    expect(
      (await page.request.post('/api/procurement/parts', { ...writeOrigin, data: input })).status(),
    ).toBe(409);
    const path = `/api/procurement/parts/${id}/status`;
    expect(
      (await student.request.patch(path, { ...writeOrigin, data: { status: 'ready' } })).status(),
    ).toBe(403);
    for (const status of ['ready', 'in_progress']) {
      expect((await page.request.patch(path, { ...writeOrigin, data: { status } })).status()).toBe(
        200,
      );
    }
    const attempts = await Promise.all(
      [1, 2].map(() =>
        page.request.patch(path, {
          ...writeOrigin,
          data: { status: 'complete', completedQuantity: 2 },
        }),
      ),
    );
    expect(attempts.map((result) => result.status()).sort()).toEqual([200, 409]);
    const detail = await (await page.request.get(`/api/procurement/parts/${id}`)).json();
    expect(detail.part.quantityOnHand).toBe(2);
    expect(detail.movements).toHaveLength(1);
    const listing = await (await page.request.get('/api/procurement/parts')).json();
    expect(listing.items.find((part: { id: number }) => part.id === id).quantityOnHand).toBe(2);
  } finally {
    await student.close();
  }
});

test('catalog edits record history and reject stale versions', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'mentor');
  const student = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(student, 'mobile-student', { returnTo: '/api/events' });
    const created = await page.request.post('/api/procurement/parts', {
      ...writeOrigin,
      data: { name: 'Revision test', partNumber: 'REVISION-TEST', source: 'manufactured' },
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const path = `/api/procurement/parts/${id}`;
    const input = {
      version: 0,
      name: 'Revision test',
      revision: 'A',
      category: 'Mechanical',
      description: '',
      upc: '',
    };
    expect((await student.request.patch(path, { ...writeOrigin, data: input })).status()).toBe(403);
    const changes = await Promise.all(
      [input, { ...input, revision: 'B' }].map((data) =>
        page.request.patch(path, { ...writeOrigin, data }),
      ),
    );
    expect(changes.map((response) => response.status()).sort()).toEqual([200, 409]);
    const detail = await (await page.request.get(path)).json();
    expect(detail.part.version).toBe(1);
    expect(detail.revisions).toHaveLength(2);
  } finally {
    await student.close();
  }
});

test('a mentor receives a purchased part into inventory', async ({ page }) => {
  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Procurement');
  await page.getByRole('button', { name: 'Add part' }).click();
  await page.getByLabel('Part name').fill('Purchased bearing');
  await page.getByLabel('Part number').fill('BROWSER-BEARING');
  await page.getByLabel('Source').selectOption('purchased');
  await page.getByLabel('UPC').fill('008888888888');
  await page.getByRole('button', { name: 'Create part' }).click();
  await page.getByRole('link', { name: 'Purchased bearing' }).click();
  await page.getByLabel('Seller').fill('Example supplier');
  await page.getByLabel('Order quantity').fill('4');
  await page.getByRole('button', { name: 'Request order' }).click();
  await expect(page.getByText('requested', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Approve order' }).click();
  await expect(page.getByText('approved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mark ordered' }).click();
  await expect(page.getByText('ordered', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Receive order' }).click();
  await expect(page.getByText('4 on hand')).toBeVisible();
  await expect(page.getByText('Order receipt')).toBeVisible();
  await page.getByLabel('Quantity change').fill('-1');
  await page.getByLabel('Reason').fill('Used for assembly');
  await page.getByRole('button', { name: 'Record adjustment' }).click();
  await expect(page.getByText('3 on hand')).toBeVisible();
  await expect(page.getByText('Used for assembly')).toBeVisible();
});

test('order receipt is authorized and recorded once under concurrent requests', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'mentor');
  const student = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(student, 'mobile-student', { returnTo: '/api/events' });
    const created = await page.request.post('/api/procurement/parts', {
      ...writeOrigin,
      data: {
        name: 'Concurrent gear',
        partNumber: 'CONCURRENT-GEAR',
        source: 'purchased',
        upc: '008888888889',
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { id: partId } = await created.json();
    const input = { partId, seller: 'Supplier', quantity: 3 };
    const order = await student.request.post('/api/procurement/orders', {
      ...writeOrigin,
      data: input,
    });
    expect(order.status(), await order.text()).toBe(201);
    const { id } = await order.json();
    const path = `/api/procurement/orders/${id}/status`;
    expect(
      (
        await student.request.patch(path, { ...writeOrigin, data: { status: 'approved' } })
      ).status(),
    ).toBe(403);
    expect(
      (await page.request.patch(path, { ...writeOrigin, data: { status: 'received' } })).status(),
    ).toBe(409);
    for (const status of ['approved', 'ordered'])
      expect((await page.request.patch(path, { ...writeOrigin, data: { status } })).status()).toBe(
        200,
      );
    const attempts = await Promise.all(
      [1, 2].map(() => page.request.patch(path, { ...writeOrigin, data: { status: 'received' } })),
    );
    expect(attempts.map((attempt) => attempt.status()).sort()).toEqual([200, 409]);
    const detail = await (await page.request.get(`/api/procurement/parts/${partId}`)).json();
    expect(detail.part.quantityOnHand).toBe(3);
    expect(detail.movements).toHaveLength(1);
    const movementPath = `/api/procurement/parts/${partId}/movements`;
    expect(
      (
        await student.request.post(movementPath, {
          ...writeOrigin,
          data: { delta: -1, reason: 'Use' },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(movementPath, { ...writeOrigin, data: { delta: 0, reason: 'Use' } })
      ).status(),
    ).toBe(400);
    const adjustments = await Promise.all(
      [1, 2].map(() =>
        page.request.post(movementPath, { ...writeOrigin, data: { delta: -2, reason: 'Use' } }),
      ),
    );
    expect(adjustments.map((attempt) => attempt.status()).sort()).toEqual([201, 409]);
    const remaining = await (await page.request.get(`/api/procurement/parts/${partId}`)).json();
    expect(remaining.part.quantityOnHand).toBe(1);
    const another = await page.request.post('/api/procurement/orders', {
      ...writeOrigin,
      data: input,
    });
    const cancelledId = (await another.json()).id;
    const cancelledPath = `/api/procurement/orders/${cancelledId}/status`;
    expect(
      (
        await page.request.patch(cancelledPath, { ...writeOrigin, data: { status: 'cancelled' } })
      ).status(),
    ).toBe(200);
    expect(
      (
        await page.request.patch(cancelledPath, { ...writeOrigin, data: { status: 'approved' } })
      ).status(),
    ).toBe(409);
  } finally {
    await student.close();
  }
});

test('a mentor downloads every matching attendance row, including the one beyond the table', async ({
  page,
}) => {
  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Attendance');
  const filters = page.getByRole('form', { name: 'Filter attendance records' });
  await filters.getByRole('searchbox', { name: 'Member' }).fill('Export Student');
  await filters.getByRole('combobox', { name: 'Record type' }).click();
  await page.getByRole('option', { name: 'Sign-in', exact: true }).click();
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

test('a mentor filters attendance by current and missing sign-outs', async ({ page }) => {
  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Attendance');
  const filters = page.getByRole('form', { name: 'Filter attendance records' });
  await page.setViewportSize({ width: 390, height: 844 });
  const more = filters.getByRole('button', { name: /Filters/ });
  const session = filters.getByRole('combobox', { name: 'Session' });
  const active = page.getByRole('row', { name: /Sam Active/ });
  const overdue = page.getByRole('row', { name: /Alex Overdue/ });
  const completed = page.getByRole('row', { name: /Correction Student/ });
  await expect(active).toContainText('Signed in');
  await expect(overdue).toContainText('Missing sign-out');
  await expect(completed).toBeVisible();
  await expect(completed).not.toContainText('Signed in');

  await expect(session).toBeHidden();
  await expect(active.getByRole('button', { name: /Actions/ })).toBeInViewport();
  await more.click();
  await session.click();
  await page.getByRole('option', { name: 'Signed in', exact: true }).click();
  await filters.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(overdue).toHaveCount(0);
  await expect(completed).toHaveCount(0);
  await expect(active).toBeVisible();

  await expect(more).toContainText('(1)');
  await more.click();
  await session.click();
  await page.getByRole('option', { name: 'Missing sign-out', exact: true }).click();
  await filters.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(overdue).toBeVisible();
  await expect(active).toHaveCount(0);
  await expect(completed).toHaveCount(0);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export attendance CSV' }).click();
  const csv = await readFile(await (await downloading).path(), 'utf8');
  expect(csv).toContain('Alex Overdue');
  expect(csv).not.toContain('Sam Active');
  expect(csv).not.toContain('Correction Student');
});

test('a mentor corrects attendance and can read the reason and change after reloading', async ({
  page,
}) => {
  await signIn(page, 'mentor');
  await openDashboardPage(page, 'Attendance');
  const row = page.getByRole('row', { name: /Correction Student/ });
  const actions = row.getByRole('button', { name: 'Actions for Correction Student' });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('End time')).toHaveValue('15:00');
  await page.getByLabel('End time').fill('16:00');
  await page.getByLabel('Reason').fill('Verified late checkout with the meeting lead');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(row.getByRole('cell', { name: '2h', exact: true })).toBeVisible();
  await page.reload();
  await expect(row.getByRole('cell', { name: '2h', exact: true })).toBeVisible();
  await expect(row.getByText('Edited')).toBeVisible();
  await actions.click();
  await page.getByRole('menuitem', { name: 'History', exact: true }).click();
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
  for (const assignment of ['Student', 'Rookie']) {
    await expect(member.getByRole('cell', { name: assignment, exact: true })).toBeVisible();
  }
});

test('a Team Admin changes roles for the selected roster members and can read them after reloading', async ({
  page,
}) => {
  await signIn(page, 'admin', { returnTo: '/roster' });
  const selectedNames = ['Correction Student', 'Export Student'];
  const member = (name: string) =>
    page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });

  await expect(page.getByRole('button', { name: 'Toggle navigation' })).toBeEnabled();
  const search = page.getByRole('searchbox', { name: 'Search members' });
  await search.fill('student');
  await expect(page.getByRole('button', { name: 'Clear search' })).toBeVisible();
  for (const name of selectedNames) {
    await expect(member(name).getByRole('cell', { name: 'Student', exact: true })).toBeVisible();
    await member(name)
      .getByRole('checkbox', { name: `Select ${name}` })
      .check();
  }
  await page.getByRole('button', { name: 'Edit roles' }).click();
  const editor = page.getByRole('dialog', { name: 'Assign role' });
  await editor.getByRole('combobox', { name: 'Role' }).click();
  await page.getByRole('option', { name: 'Student Leader', exact: true }).click();
  await editor.getByRole('button', { name: 'Save assignments' }).click();
  await expect(editor).toBeHidden();
  await expect(search).toHaveValue('student');

  for (const name of selectedNames) {
    await expect(
      member(name).getByRole('cell', { name: 'Student Leader', exact: true }),
    ).toBeVisible();
  }
  await page.reload();
  for (const name of selectedNames) {
    await expect(
      member(name).getByRole('cell', { name: 'Student Leader', exact: true }),
    ).toBeVisible();
  }
  await expect(
    member('Credit Student').getByRole('cell', { name: 'Student', exact: true }),
  ).toBeVisible();
});

test('a Team Admin can discard an individual edit and save an experience change', async ({
  page,
}) => {
  await signIn(page, 'admin', { returnTo: '/roster' });
  const member = page.getByRole('row', { name: /Correction Student/ });
  const editor = page.getByRole('dialog', { name: 'Edit member' });
  const experience = editor.getByRole('combobox', { name: 'Experience' });
  const chooseVeteran = async () => {
    await experience.click();
    await page.getByRole('option', { name: 'Veteran', exact: true }).click();
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await member.getByRole('button', { name: 'Correction Student', exact: true }).click();
  await expect(experience).toHaveText('Rookie');
  await chooseVeteran();
  await expect(editor.getByRole('button', { name: 'Save assignment' })).toBeInViewport();
  await editor.getByRole('button', { name: 'Cancel' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Discard changes?' });
  await confirm.getByRole('button', { name: 'Keep editing' }).click();
  await expect(editor.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(experience).toHaveText('Veteran');
  await page.keyboard.press('Escape');
  await confirm.getByRole('button', { name: 'Discard changes' }).click();
  await expect(editor).toBeHidden();

  await page.setViewportSize({ width: 1440, height: 900 });
  await member.getByRole('button', { name: 'Edit Correction Student' }).click();
  await expect(experience).toHaveText('Rookie');
  await chooseVeteran();
  await editor.getByRole('button', { name: 'Save assignment' }).click();
  await expect(editor).toBeHidden();
  const veteran = member.getByRole('cell', { name: 'Veteran', exact: true });
  await expect(veteran).toBeVisible();
  await page.reload();
  await expect(veteran).toBeVisible();
});

test('the roster shows connected provider names only to Team Admins', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'admin', { returnTo: '/roster' });
  const roster = page.getByRole('table');
  const credit = roster.getByRole('row', { name: /Credit Student/ });
  await expect(credit.getByText('Credit Student', { exact: true })).toHaveCount(1);
  await expect(roster.getByText(/^Discord:/)).toHaveCount(0);

  const editor = page.getByRole('dialog', { name: 'Edit member' });
  await credit.getByRole('button', { name: 'Credit Student', exact: true }).click();
  await editor.getByText('Connected accounts', { exact: true }).click();
  await expect(editor.getByText('Discord', { exact: true })).toBeVisible();
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await expect(editor).toBeHidden();
  await roster.getByRole('button', { name: 'Correction Student', exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(editor.getByText('Connected accounts', { exact: true })).toHaveCount(0);

  const path = '/api/roster/current';
  const response = await page.request.get(`${path}?includeRemoved=true`);
  expect(response.ok()).toBe(true);
  const { members } = (await response.json()) as {
    members: { userId: string; linkedProviders?: string[] }[];
  };
  expect(members.find(({ userId }) => userId === 'credit-student')?.linkedProviders).toEqual([
    'discord',
  ]);
  expect(members.filter(({ userId }) => userId === 'export')).toMatchObject([
    { linkedProviders: ['github', 'google'] },
  ]);
  expect(members.find(({ userId }) => userId === 'edit')?.linkedProviders).toEqual([]);
  expect(JSON.stringify(members)).not.toMatch(/"[\w_]*(?:token|account_?id)[\w_]*"\s*:/i);

  const mentor = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(mentor, 'mentor', { returnTo: '/roster' });
    const response = await mentor.request.get(path);
    expect(response.ok()).toBe(true);
    const { members } = await response.json();
    expect(members).toContainEqual(expect.objectContaining({ userId: 'credit-student' }));
    expect(JSON.stringify(members)).not.toMatch(/"linkedProviders"\s*:/);
  } finally {
    await mentor.close();
  }
});

test('a Team Admin can change season membership and account access independently', async ({
  page,
}) => {
  await signIn(page, 'admin', { returnTo: '/roster' });
  const member = page.getByRole('row', { name: /Credit Student/ });
  const enabled = member.getByText('Enabled', { exact: true });
  const suspended = member.getByRole('cell', { name: 'Suspended', exact: true });
  const change = async (action: string, reason?: string) => {
    await member.getByRole('button', { name: 'Actions for Credit Student' }).click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    const confirmation = page.getByRole('alertdialog');
    if (reason) await confirmation.getByRole('textbox', { name: 'Optional reason' }).fill(reason);
    await confirmation.getByRole('button', { name: action, exact: true }).click();
    await expect(confirmation).toBeHidden();
  };

  await change('Suspend account access', 'Review account access');
  await expect(suspended).toBeVisible();
  await page.reload();
  await expect(suspended).toBeVisible();
  await change('Restore account access');
  await expect(enabled).toBeVisible();

  await change('Remove from season', 'No longer participating this season');
  await expect(member).toBeHidden();
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Membership status' }).click();
  await page.getByRole('option', { name: 'Removed members', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(member.getByText('Removed', { exact: true })).toBeVisible();
  await change('Restore to season');
  await expect(member).toBeHidden();
  await page.reload();
  await expect(member).toBeVisible();
});

test('a Team Admin configures missed sign-out credit independently of the display', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'admin', { returnTo: '/settings/attendance' });
  const threshold = page.getByLabel('Minimum elapsed minutes');
  const credit = page.getByLabel('Credit minutes');
  const original = [await threshold.inputValue(), await credit.inputValue()];
  try {
    await threshold.fill('240');
    await page.getByLabel('Credit method').selectOption('percentage');
    await page.getByLabel('Scheduled meeting percentage').fill('60');
    await credit.fill('45');
    await page.getByRole('button', { name: 'Save credit rules' }).click();
    await expect(page.getByText('Credit rules saved.')).toBeVisible();
    await page.reload();
    await expect(threshold).toHaveValue('240');
    await expect(page.getByLabel('Scheduled meeting percentage')).toHaveValue('60');
    await expect(credit).toHaveValue('45');
    const basic = await browser.newPage({
      baseURL,
      storageState: await page.context().storageState(),
      javaScriptEnabled: false,
    });
    try {
      await basic.goto('/settings/attendance');
      await basic.getByLabel('Credit method').selectOption('fixed');
      await basic.getByLabel('Credit minutes').fill('75');
      await basic.getByRole('button', { name: 'Save credit rules' }).click();
      await expect(basic.getByText('Credit rules saved.')).toBeVisible();
      await page.reload();
      await expect(page.getByLabel('Credit method')).toHaveValue('fixed');
      await expect(credit).toHaveValue('75');
    } finally {
      await basic.context().close();
    }
  } finally {
    await page.request.put('/api/settings/attendance/credit', {
      ...writeOrigin,
      data: {
        staleMinutes: Number(original[0]),
        creditMinutes: Number(original[1]),
        meetingPercent: null,
      },
    });
  }
});

test('a Team Admin rotates the display password and locks an active attendance monitor', async ({
  browser,
  baseURL,
  page: admin,
}) => {
  await signIn(admin, 'admin');
  await openDashboardPage(admin, 'Attendance settings');
  await expect(admin).toHaveURL('/settings/attendance');

  async function savePassword(action: 'Set password' | 'Change password', password: string) {
    await admin.getByRole('button', { name: action }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('New password', { exact: true }).fill(password);
    await dialog.getByLabel('Confirm new password', { exact: true }).fill(password);
    await dialog.getByRole('button', { name: 'Save password' }).click();
    await expect(dialog).toBeHidden();
    await expect(admin.getByText('Display password saved.')).toBeVisible();
  }

  await savePassword('Set password', 'first-display-password');
  await admin.reload();
  await expect(admin.getByText('Fixture Admin', { exact: true }).first()).toBeVisible();

  const display = await browser.newPage({ baseURL });
  try {
    await display.clock.install();
    await display.goto('/attendance/display');
    const password = display.getByLabel('Display password');
    const unlock = display.getByRole('button', { name: 'Unlock display' });
    const code = display.locator('[aria-live="polite"]').filter({ hasText: /^\d{4}$/ });
    await password.fill('first-display-password');
    await unlock.click();
    await expect(code).toBeVisible();

    const seedResponse = display.waitForResponse('**/api/attendance-display/seed');
    const documentResponse = await display.reload();
    await expect(code).toBeVisible();
    const { secret } = await (await seedResponse).json();
    expect(/^[A-Z2-7]{32}$/.test(secret)).toBe(true);
    expect(typeof secret).toBe('string');
    const html = await documentResponse?.text();
    expect(Boolean(html)).toBe(true);
    expect(html?.includes(secret)).toBe(false);
    const flight = await display.request.get('/attendance/display', { headers: { RSC: '1' } });
    expect(flight.ok()).toBe(true);
    expect(flight.headers()['content-type']).toContain('text/x-component');
    expect((await flight.text()).includes(secret)).toBe(false);
    let seedRequests = 0;
    display.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/attendance-display/seed') seedRequests++;
    });
    const focusCheck = display.waitForResponse('**/api/attendance-display/session');
    await display.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await focusCheck).ok()).toBe(true);
    expect(seedRequests).toBe(0);
    await savePassword('Change password', 'second-display-password');
    const check = display.waitForResponse('**/api/attendance-display/session');
    await display.clock.fastForward(30_000);
    expect((await check).status()).toBe(401);
    await expect(password).toBeVisible();
    await expect(code).toBeHidden();
    await password.fill('first-display-password');
    await unlock.click();
    await expect(display.getByText('Incorrect display password.')).toBeVisible();
    await password.fill('second-display-password');
    const afterRotation = display.waitForResponse('**/api/attendance-display/seed');
    await unlock.click();
    await expect(code).toBeVisible();
    expect((await (await afterRotation).json()).secret === secret).toBe(true);
    await display.getByRole('button', { name: 'Log out' }).click();
    await expect(unlock).toBeEnabled();
    await display.reload();
    await expect(password).toBeVisible();
  } finally {
    await display.context().close();
  }
});

test('a student completes onboarding and facility attendance on a phone', async ({
  browser,
  baseURL,
  page: display,
}) => {
  const admin = await browser.newPage({ baseURL });
  try {
    await signIn(admin, 'admin');
    const response = await admin.request.put('/api/settings/attendance/display-password', {
      data: { password: 'phone-test-password' },
    });
    expect(response.status()).toBe(204);
  } finally {
    await admin.context().close();
  }
  await display.goto('/attendance/display');
  await display.getByLabel('Display password').fill('phone-test-password');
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
    const before = await student.request.get('/api/roster/me');
    expect(before.ok()).toBe(true);
    const assignment = await before.json();
    expect(assignment).toMatchObject({ role: 'student', studentExperience: 'rookie' });
    await expect(student.getByRole('button', { name: 'Toggle navigation' })).toHaveCount(0);
    const first = student.getByLabel('First name');
    const last = student.getByLabel('Last name');
    await first.fill('Mobile');
    await student.getByRole('button', { name: 'Save and continue' }).click();
    await expect(last).toBeFocused();
    await last.fill('Rookie');
    await student.getByRole('button', { name: 'Save and continue' }).click();
    await expect(student).toHaveURL('/');
    const savedProfile = await student.request.get('/api/roster/profile');
    expect(savedProfile.ok()).toBe(true);
    expect(await savedProfile.json()).toMatchObject({ preferredName: 'Mobile Rookie' });
    const after = await student.request.get('/api/roster/me');
    expect(after.ok()).toBe(true);
    expect(await after.json()).toEqual(assignment);
    const navigation = await openMobileNavigation(student);
    await navigation.getByRole('link', { name: 'My attendance' }).click();
    await expect(student.getByRole('heading', { name: 'My attendance' })).toBeVisible();
    await expect(
      student.getByRole('main').getByText('Not signed in', { exact: true }),
    ).toBeVisible();
    expect(await student.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await student.evaluate(() => window.innerWidth),
    );

    expect((await student.request.get('/api/attendance/records/present')).status()).toBe(403);
    const mentor = await browser.newPage({ baseURL });
    try {
      await signIn(mentor, 'mentor', { returnTo: '/attendance' });
      await mentor.getByRole('link', { name: 'Who’s signed in' }).click();
      const roster = mentor.getByRole('main');
      await expect(roster.getByText('Sam Active')).toBeVisible();
      await expect(roster.getByText('Alex Overdue')).toHaveCount(0);
      const search = mentor.getByRole('searchbox', { name: 'Find a person' });
      await expect(mentor.getByLabel('Team date and time')).toBeHidden();
      await search.fill('rook');
      await expect(roster.getByText('Sam Active')).toHaveCount(0);
      await expect(roster.getByText('No matching sign-in')).toBeVisible();
      const rookie = roster.getByText('Mobile Rookie');
      await expect(rookie).toHaveCount(0);
      for (const [action, confirmation] of [
        ['Sign in', 'You signed in.'],
        ['Sign out', 'You signed out.'],
      ]) {
        await expect(display.getByText(/New code in (?:[5-9]|[1-9]\d+)s/)).toBeVisible();
        await student.getByLabel('Facility code').fill(await displayedCode.innerText());
        await student.getByRole('button', { name: action, exact: true }).click();
        await expect(student.getByText(confirmation)).toBeVisible();
        if (action === 'Sign in') await expect(rookie).toBeVisible();
        else {
          await expect(rookie).toHaveCount(0);
          await expect(roster.getByText('No matching sign-in')).toBeVisible();
        }
      }
      await search.fill('Correction');
      await mentor.getByRole('button', { name: /Live now/ }).click();
      await mentor.getByRole('button', { name: '15 minutes ago' }).click();
      await expect(mentor.getByRole('link', { name: 'Go live' })).toBeVisible();
      await mentor.getByRole('button', { name: /Attendance at/ }).click();
      await mentor.getByLabel('Team date and time').fill('2025-01-15T14:00');
      await mentor.getByRole('button', { name: 'Apply' }).click();
      await expect(mentor.getByRole('button', { name: /Jan 15, 2025.*2:00 PM ET/ })).toBeVisible();
      await expect(search).toHaveValue('Correction');
      await expect(roster.getByText('Correction Student')).toBeVisible();
      await search.clear();
      await expect(roster.getByText('Export Student')).toHaveCount(0);
      await mentor.getByRole('link', { name: 'Go live' }).click();
      await expect(roster.getByText('Sam Active')).toBeVisible();
    } finally {
      await mentor.context().close();
    }
    await student.reload();
    await expect(
      student.getByRole('main').getByText('Not signed in', { exact: true }),
    ).toBeVisible();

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

test('a mentor cannot view or change attendance settings', async ({ page }) => {
  await signIn(page, 'mentor');
  await expect(page.getByRole('button', { name: 'Toggle navigation' })).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Attendance settings' })).toHaveCount(0);
  const settings = '/api/settings/attendance';
  expect((await page.request.get(settings)).status()).toBe(403);
  const change = await page.request.put(`${settings}/display-password`, {
    data: { password: 'unauthorized-change' },
  });
  expect(change.status()).toBe(403);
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
  await expect(page.getByLabel('Event time zone')).toHaveValue('America/New_York');
  await page.getByLabel('Event time zone').selectOption('America/Chicago');
  await page.getByLabel('Start time').fill('23:58');
  await page.getByLabel('End time').fill('23:59');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByRole('button', { name: 'Create event' })).toBeHidden();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByText('Browser test meeting', { exact: true })).toBeVisible();
  const scheduled = page.locator('[data-slot=card]').filter({ hasText: 'Browser test meeting' });
  await scheduled.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Event time zone')).toHaveValue('America/Chicago');
  await expect(page.getByLabel('Start time')).toHaveValue('23:58');
  await page.getByLabel('Location').fill('Updated practice room');
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.getByText('Updated practice room', { exact: true })).toBeVisible();
  await scheduled.getByRole('button', { name: 'Cancel event' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeHidden();
  await expect(scheduled.getByRole('button', { name: 'Cancel event' })).toBeFocused();
  await scheduled.getByRole('button', { name: 'Cancel event' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel event' }).click();
  const pastEvents = page.getByRole('region', { name: 'Past and cancelled events' });
  await expect(pastEvents.getByText('Browser test meeting', { exact: true })).toBeVisible();
  await expect(pastEvents.getByText('Cancelled', { exact: true })).toBeVisible();
});

test('event writes share validation and the calendar lists managed outreach', async ({ page }) => {
  await signIn(page, 'admin', { returnTo: '/events' });
  const endpoint = '/api/events';
  const listing = await page.request.get(endpoint);
  expect(listing.ok()).toBe(true);
  const outreach = (await listing.json()).find(
    (event: { name: string }) => event.name === 'Completed outreach demo',
  );
  expect(outreach).toMatchObject({ managedOutreach: true });

  const input = {
    seasonId: outreach.seasonId,
    name: ' Event validation rehearsal ',
    description: ' Temporary notes ',
    location: 'Workshop',
    startsAt: '2026-11-10T16:00:00-05:00',
    endsAt: '2026-11-10T18:00:00-05:00',
    eventType: 'meeting',
    hourCategory: 'meeting',
  };
  const invalidCreate = await page.request.post(endpoint, {
    ...writeOrigin,
    data: { ...input, location: ' ' },
  });
  expect(invalidCreate.status()).toBe(400);
  expect(await invalidCreate.json()).toMatchObject({ message: 'Location is required' });

  const create = await page.request.post(endpoint, { ...writeOrigin, data: input });
  expect(create.status(), await create.text()).toBe(201);
  const event = await create.json();
  try {
    expect(event).toMatchObject({
      name: 'Event validation rehearsal',
      description: 'Temporary notes',
      startsAt: '2026-11-10T21:00:00.000Z',
      endsAt: '2026-11-10T23:00:00.000Z',
    });

    const patch = (id: number, data: object) =>
      page.request.patch(`${endpoint}/${id}`, { ...writeOrigin, data });
    const invalidLocation = await patch(event.id, { location: ' ' });
    expect(invalidLocation.status()).toBe(400);
    expect(await invalidLocation.json()).toMatchObject({ message: 'Location is required' });
    const invalidEnd = await patch(event.id, { endsAt: event.startsAt });
    expect(invalidEnd.status()).toBe(400);
    expect(await invalidEnd.json()).toMatchObject({ message: 'End time must be after start time' });
    expect((await patch(outreach.id, { description: null })).status()).toBe(403);

    const update = await patch(event.id, { description: null });
    expect(update.ok(), await update.text()).toBe(true);
    expect(await update.json()).toMatchObject({
      name: event.name,
      description: null,
      location: event.location,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
    });

    await page.reload();
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.getByText(event.name, { exact: true })).toBeVisible();
    const outreachCard = page.locator('[data-slot=card]').filter({ hasText: outreach.name });
    await expect(outreachCard.getByRole('link', { name: 'View in Outreach' })).toBeVisible();
    await expect(outreachCard.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  } finally {
    // Remove the rehearsal meeting so it cannot change later attendance targets.
    const removal = await page.request.delete(`${endpoint}/${event.id}`, writeOrigin);
    expect(removal.ok(), await removal.text()).toBe(true);
  }
});

test('meeting removal protects existing attendance', async ({ page }) => {
  await signIn(page, 'admin', { returnTo: '/events' });
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const meeting = page.locator('[data-slot=card]').filter({ hasText: 'Progress excused meeting' });
  await meeting.getByRole('button', { name: 'Added by mistake?' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove meeting' }).click();
  await expect(meeting.getByRole('alert')).toContainText('linked records');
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
    const published = await mentor.request.get('/api/events');
    const practice = (await published.json()).find(
      (event: { name: string }) => event.name === 'Team practice',
    );
    expect((await mentor.request.delete(`/api/events/${practice.id}`)).status()).toBe(403);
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

  const practice = upcoming.locator('[data-slot=card]').filter({ hasText: 'Team practice' });
  await practice.nth(1).getByRole('button', { name: 'Added by mistake?' }).click();
  const confirmation = page.getByRole('alertdialog');
  await expect(confirmation).toContainText('Cancel event');
  await expect(confirmation.getByRole('button', { name: 'Go back' })).toBeFocused();
  await confirmation.getByRole('button', { name: 'Remove meeting' }).click();
  await expect(practice).toHaveCount(2);
  const remaining = await page.request.get('/api/events');
  expect(
    (await remaining.json()).filter((event: { name: string }) => event.name === 'Team practice'),
  ).toEqual([meetings[0], meetings[2]]);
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
      [first, second].map((student) =>
        student.request.post(`/api/outreach/${id}/register`, writeOrigin),
      ),
    );
    expect(results.map((result) => result.status()).sort()).toEqual([201, 409]);
    const [winner, waiting] = results[0]?.ok() ? [first, second] : [second, first];
    expect((await winner.request.post(`/api/outreach/${id}/register`, writeOrigin)).ok()).toBe(
      true,
    );
    const roster = await page.request.get(`/api/outreach/${id}/participants`);
    expect(await roster.json()).toHaveLength(1);
    expect((await winner.request.post(`/api/outreach/${id}/withdraw`, writeOrigin)).status()).toBe(
      409,
    );
    expect((await waiting.request.post(`/api/outreach/${id}/register`, writeOrigin)).status()).toBe(
      409,
    );
    const listing = await waiting.request.get('/api/outreach');
    expect((await listing.json()).opportunities).toContainEqual(
      expect.objectContaining({ id, capacity: 1, registeredCount: 1 }),
    );
    const calendar = await waiting.request.get('/api/events');
    expect(await calendar.json()).toContainEqual(
      expect.objectContaining({ id, name: 'Community demo', eventType: 'outreach' }),
    );
    expect((await page.request.post(`/api/outreach/${id}/cancel`, writeOrigin)).ok()).toBe(true);
    expect((await winner.request.post(`/api/outreach/${id}/register`, writeOrigin)).status()).toBe(
      409,
    );
  } finally {
    await first.close();
    await second.close();
  }
});

async function showCommitments(page: Page) {
  await page.getByText(/My commitments/).click();
}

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
    await showCommitments(outgoing);
    const requestSwap = async () => {
      await outgoingEvent.getByRole('button', { name: 'Request swap' }).click();
      await outgoingEvent.getByLabel('Replacement').selectOption({ label: 'Credit Student' });
      await outgoingEvent.getByRole('button', { name: 'Send swap request' }).click();
      await expect(outgoingEvent.getByText('Waiting for Credit Student to accept.')).toBeVisible();
      await expect(outgoingEvent.getByText('Registered', { exact: true })).toBeVisible();
      await incoming.reload();
      await expect(incoming.getByRole('heading', { name: /Swap requests/ })).toBeVisible();
      await expect(incomingEvent.getByRole('button', { name: 'Accept swap' })).toBeVisible();
    };
    await requestSwap();
    await incomingEvent.getByRole('button', { name: 'Decline swap' }).click();
    await expect(incomingEvent).toHaveCount(0);
    await incoming.getByRole('checkbox', { name: 'Show all upcoming events' }).check();
    await expect(incomingEvent.getByText('Swap declined')).toBeVisible();
    await outgoing.reload();
    await showCommitments(outgoing);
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
    expect((await outgoing.request.post(accept, writeOrigin)).status()).toBe(403);
    expect((await page.request.post(accept, writeOrigin)).status()).toBe(403);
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
    await showCommitments(incoming);
    await expect(incomingEvent.getByText('Registered', { exact: true })).toBeVisible();
    await expect(incomingEvent.getByText('0 of 1 spots available')).toBeVisible();
    expect((await incoming.request.post(accept, writeOrigin)).status()).toBe(409);
    await outgoing.reload();
    await outgoing.getByRole('checkbox', { name: 'Show all upcoming events' }).check();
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
      outgoing.request.post(`${reversePath}/accept`, writeOrigin),
      incoming.request.post(`${reversePath}/cancel`, writeOrigin),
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
    await showCommitments(phone);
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
  let connection: 'connected' | 'connecting' | 'failed' = 'connected';
  await signIn(page, 'admin', { returnTo: '/settings/bot', landingPage: '/settings/discord' });
  await page.route('**/api/settings/bot', (route) =>
    route.fulfill({
      json: {
        desiredEnabled: true,
        tokenConfigured: true,
        connection,
        statusMessage: 'Fixture bot',
        ...(connection === 'failed'
          ? { message: 'Discord rejected the saved bot token. Replace it in Settings and retry.' }
          : {}),
      },
    }),
  );

  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  connection = 'connecting';
  await expect(page.getByText('Connecting', { exact: true })).toBeVisible();
  connection = 'failed';
  await expect(
    page.getByText('Discord rejected the saved bot token. Replace it in Settings and retry.'),
  ).toBeVisible();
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

  const findPage = page.getByRole('button', { name: 'Find a page' });
  const palette = page.getByRole('dialog', { name: 'Find a page' });
  const search = palette.getByRole('combobox');
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  await search.fill('Discord');
  await expect(palette.getByText('No matching pages')).toBeVisible();
  await search.fill('Outreach');
  await expect(palette.getByRole('option', { name: 'Outreach' })).toBeVisible();
  await search.press('Escape');
  await expect(membership).toHaveAttribute('aria-expanded', 'false');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(search).toBeHidden();
  await expect(findPage).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Attendance', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Calendar', exact: true })).toHaveCount(0);
  await membership.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('link', { name: 'Roster' })).toBeVisible();

  await membership.click();
  await page.setViewportSize({ width: 390, height: 844 });
  let drawer = await openMobileNavigation(page);
  await expect(drawer.locator('input')).toHaveCount(0);
  await expect(palette).toBeHidden();
  const mobileMembership = drawer.getByRole('button', { name: 'Membership', exact: true });
  await expect(mobileMembership).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toggle).toBeFocused();

  await findPage.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await search.fill('Outreach');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/outreach$/);
  await expect(palette).toBeHidden();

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
    const rows = await (
      await page.request.get('http://127.0.0.1:43171/api/attendance/member-progress')
    ).json();
    expect(rows.some((row: object) => 'eligibility' in row)).toBe(role === 'admin');
    await page.getByRole('searchbox', { name: 'Search members' }).fill('progress leader');
    await expect(leader).toBeVisible();
    await expect(page.getByRole('row', { name: /Progress Member/ })).toHaveCount(0);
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

test('a promotion keeps the original attendance target unless the admin corrects it', async ({
  page,
}) => {
  await signIn(page, 'admin', { returnTo: '/roster' });
  const member = page.getByRole('row', { name: /Progress Member/ });
  const edit = member.getByRole('button', { name: 'Progress Member', exact: true });
  const editor = page.getByRole('dialog', { name: 'Edit member' });
  const initial = editor.getByRole('checkbox', { name: /Leader at season start/i });
  const save = editor.getByRole('button', { name: 'Save assignment' });
  await edit.click();
  await editor.getByRole('combobox', { name: 'Role' }).click();
  await page.getByRole('option', { name: 'Student Leader' }).click();
  await expect(initial).not.toBeChecked();
  await save.click();
  await expect(editor).toBeHidden();
  await expect(member.getByRole('cell', { name: 'Student Leader', exact: true })).toBeVisible();
  await page.reload();
  await edit.click();
  await expect(editor).toContainText('Attendance 76.47% / 75%');
  await initial.check();
  await save.click();
  await expect(editor).toBeHidden();
  await page.reload();
  await edit.click();
  await expect(editor).toContainText('Attendance 76.47% / 85%');
  await expect(initial).toBeChecked();
  await initial.uncheck();
  await editor.getByRole('combobox', { name: 'Role' }).click();
  await page.getByRole('option', { name: 'Student', exact: true }).click();
  await save.click();
  await expect(editor).toBeHidden();
  await expect(member.getByRole('cell', { name: 'Student', exact: true })).toBeVisible();
  await edit.click();
  await expect(editor).toContainText('Attendance 76.47% / 75%');
});

test('a Team Admin manages competition eligibility for a student leader', async ({
  browser,
  page: student,
  baseURL,
}) => {
  await signIn(student, 'progress-leader');
  const summary = student.getByRole('region', { name: 'Competition eligibility' });
  const ineligible = summary.getByText('Ineligible', { exact: true });
  const eligible = summary.getByText('Eligible', { exact: true });
  await expect(ineligible).toBeVisible();

  const adminContext = await browser.newContext({ baseURL });
  const admin = await adminContext.newPage();
  try {
    await signIn(admin, 'admin', { returnTo: '/roster' });
    const leader = admin.getByRole('row', { name: /Progress Leader/ });
    const edit = leader.getByRole('button', { name: 'Progress Leader', exact: true });
    const editor = admin.getByRole('dialog', { name: 'Edit member' });
    const save = editor.getByRole('button', { name: 'Save decision' });
    await expect(leader).toBeVisible();
    await expect(leader).not.toContainText('Ineligible');
    const report = await adminContext.newPage();
    await report.goto('/reports/member-progress');
    const progress = report.getByRole('row', { name: /Progress Leader/ });
    await expect(progress).toContainText('Ineligible');
    await expect(report.getByRole('columnheader', { name: 'Outreach / target' })).toBeVisible();
    await expect(progress).toContainText('0 / 50 h');
    await edit.click();
    await editor.getByRole('radio', { name: 'Eligible', exact: true }).check();
    const reason = 'Travel approved at the mentor meeting';
    await editor.getByLabel('Override reason').fill(reason);
    await save.click();
    await expect(editor).toBeHidden();
    await report.reload();
    await expect(progress.getByText('Eligible', { exact: true })).toBeVisible();
    const filter = report.getByRole('combobox', { name: 'Filter by eligibility' });
    await filter.click();
    await report.getByRole('option', { name: 'Ineligible', exact: true }).click();
    await expect(progress).toHaveCount(0);
    await filter.click();
    await report.getByRole('option', { name: 'Eligible', exact: true }).click();
    await expect(progress).toContainText('Admin override');
    await student.reload();
    await expect(eligible).toBeVisible();
    await expect(summary.getByText('Admin override', { exact: true })).toBeVisible();
    await expect(summary).toContainText('50 hours to go');
    await expect(student.getByText(reason)).toHaveCount(0);

    await admin.reload();
    await edit.click();
    await editor.getByRole('radio', { name: 'Use calculation' }).check();
    await editor.getByLabel('Override reason').fill('Restore normal eligibility checks');
    await save.click();
    await expect(editor).toBeHidden();
    await report.reload();
    await expect(progress.getByText('Ineligible', { exact: true })).toBeVisible();

    // 13 optional hours cover 75% of 17 required hours after the 3-hour excuse.
    await openDashboardPage(admin, 'Seasons');
    const target = admin.getByRole('spinbutton', { name: 'Leadership attendance (%)' });
    const outreach = admin.getByRole('checkbox', { name: 'Enable rookie outreach' });
    const saveRules = admin.getByRole('button', { name: 'Save requirements' });
    await expect(target).toHaveValue('85');
    const secondTab = await admin.context().newPage();
    await secondTab.goto('/seasons');
    await secondTab.getByRole('spinbutton', { name: 'Veteran outreach (hours)' }).fill('120');
    await target.fill('75');
    await outreach.uncheck();
    await saveRules.click();
    await expect(admin.getByText('Requirements saved.')).toBeVisible();
    await student.reload();
    await expect(eligible).toBeVisible();
    await expect(summary.getByText('Admin override', { exact: true })).toHaveCount(0);
    await expect(summary).toContainText('76.47% attended · 75% required');

    await secondTab.getByRole('button', { name: 'Save requirements' }).click();
    await expect(
      secondTab.getByRole('alert').filter({ hasText: 'Requirements changed' }),
    ).toContainText(/reload|refresh/i);
    await secondTab.reload();
    await expect(
      secondTab.getByRole('spinbutton', { name: 'Leadership attendance (%)' }),
    ).toHaveValue('75');
    await expect(
      secondTab.getByRole('spinbutton', { name: 'Veteran outreach (hours)' }),
    ).toHaveValue('100');
    await secondTab.close();

    await admin.getByRole('button', { name: 'Add season' }).click();
    await admin.getByRole('button', { name: 'Create season' }).click();
    await expect(admin.getByText('Upcoming season', { exact: true })).toBeVisible();
    await admin.getByRole('link', { name: 'Requirements', exact: true }).click();
    await expect(admin).toHaveURL(/seasonId=\d+#requirements/);
    await expect(target).toHaveValue('75');
    await expect(outreach).not.toBeChecked();

    // Changes to the new season must leave the current student's result alone.
    await target.fill('90');
    await saveRules.click();
    await expect(admin.getByText('Requirements saved.')).toBeVisible();
    await student.reload();
    await expect(eligible).toBeVisible();

    await admin.goto('/seasons');
    await expect(target).toHaveValue('75');
    await target.fill('85');
    await outreach.check();
    await saveRules.click();
    await expect(admin.getByText('Requirements saved.')).toBeVisible();
    await student.reload();
    await expect(ineligible).toBeVisible();
  } finally {
    await adminContext.close();
  }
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

test('outreach programs publish weekly sessions with a standing roster and skip breaks', async ({
  page,
}) => {
  await signIn(page, 'mentor', { returnTo: '/outreach' });
  await page.getByRole('tab', { name: /Programs/ }).click();
  await page.getByRole('button', { name: 'New program' }).click();
  const name = 'Cedar Grove robotics club';
  await page.getByLabel('Program name').fill(name);
  await page.getByLabel('Partner').fill('Cedar Grove Elementary');
  await page.getByLabel('Location', { exact: true }).fill('Media center');
  await page.getByLabel('Program type').selectOption('school');
  await page.getByRole('button', { name: 'Save program' }).click();

  // Four Wednesdays starting next week, with the second one off.
  const first = new Date();
  first.setUTCDate(first.getUTCDate() + 7 + ((10 - first.getUTCDay()) % 7));
  const week = (n: number) => new Date(+first + n * 7 * 86_400_000).toISOString().slice(0, 10);
  await page.getByRole('button', { name: 'Add schedule' }).click();
  await page.getByLabel('Repeats').selectOption('weekly');
  await page.getByLabel('Starts on').fill(week(0));
  await page.getByLabel('Ends on').fill(week(3));
  await page.getByRole('checkbox', { name: 'Wednesday' }).check();
  await page.getByLabel('Start time').fill('15:00');
  await page.getByLabel('End time').fill('17:00');
  await page.getByLabel('Capacity').fill('2');
  await page.getByRole('button', { name: 'Add break' }).click();
  await page.getByLabel('Break name').fill('Teacher workday');
  await page.getByLabel('Break starts').fill(week(1));
  await page.getByLabel('Break ends').fill(week(1));
  await page.getByRole('button', { name: 'Preview dates' }).click();
  const publish = page.getByRole('button', { name: /Publish schedule/ });
  await expect(publish).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: '3 sessions' }).getByRole('listitem'),
  ).toHaveText([week(0), week(2), week(3)]);
  const sessions = async () => {
    const listing = await (await page.request.get('/api/outreach')).json();
    return listing.opportunities.filter((item: { name: string }) => item.name === name);
  };
  expect(await sessions()).toHaveLength(0);
  const publication = page.waitForRequest(
    (request) => request.url().endsWith('/schedules') && request.method() === 'POST',
  );
  await publish.click();
  await expect(page.getByText('0 of 2 volunteers')).toHaveCount(3);
  const request = await publication;
  const retry = await page.request.post(request.url(), { data: request.postDataJSON() });
  expect(retry.ok(), await retry.text()).toBe(true);
  const dates = await sessions();
  expect(dates.map((s: { startsAt: string }) => s.startsAt.slice(0, 10))).toEqual([
    week(0),
    week(2),
    week(3),
  ]);

  await page.getByRole('tab', { name: 'Roster' }).click();
  await page.getByLabel('Student', { exact: true }).selectOption('credit-student');
  await page.getByLabel('Starts on').fill(week(2));
  await page.getByRole('button', { name: 'Add to roster' }).click();
  await expect(
    page.getByText('Credit Student', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/outreach[?]tab=programs&programId=\d+/);
  await page.reload();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByText('0 of 2 volunteers')).toHaveCount(1);
  await expect(page.getByText('1 of 2 volunteers')).toHaveCount(2);
  await page.getByRole('tab', { name: 'Attendance' }).click();
  await expect(page.getByText('4 open spots')).toBeVisible();

  const future = await page.request.put(`/api/outreach/${dates[1].id}/roll`, {
    data: { marks: [{ userId: 'credit-student', outcome: 'absent' }] },
  });
  expect(future.status()).toBe(409);
  await page.getByRole('tab', { name: 'Schedule' }).click();
  await page.getByRole('button', { name: 'Manage session' }).nth(1).click();
  await page.getByLabel('Apply to').selectOption('following');
  await expect(page.getByText(/2 sessions · 2 registrations/)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel sessions' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel sessions' }).click();
  await expect(page.getByText('Cancelled', { exact: true })).toHaveCount(2);
  expect(await sessions()).toMatchObject([
    { id: dates[0].id, status: 'scheduled' },
    { id: dates[1].id, status: 'cancelled' },
    { id: dates[2].id, status: 'cancelled' },
  ]);
});

test('outreach attendance on mobile records substitutes, protects hours and corrects a single week', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.setViewportSize(devices['Pixel 7'].viewport);
  await signIn(page, 'mentor', { returnTo: '/outreach' });
  const program = 'Ridgeview Robotics Club';
  const listing = await (await page.request.get('/api/outreach')).json();
  const [previous, latest] = listing.opportunities.filter(
    (event: { name: string }) => event.name === program,
  );
  const roll = `/api/outreach/${latest.id}/roll`;
  const student = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(student, 'credit-student', { returnTo: '/outreach' });
    const overview = `${process.env.API_INTERNAL_URL}/api/attendance/overview`;
    const hours = async () => (await (await student.request.get(overview)).json()).hours.outreach;
    const baseline = await hours();
    const openAttendance = async () => {
      await expect(page.getByRole('heading', { name: program, exact: true })).toBeVisible();
      await page.getByRole('tab', { name: 'Attendance' }).click();
      await page.getByLabel('Session to review').selectOption(String(latest.id));
    };
    await page.getByRole('tab', { name: /Programs/ }).click();
    await page.getByRole('button', { name: program, exact: true }).click();
    await page.getByRole('button', { name: 'Edit program' }).click();
    await page.getByLabel('People reached').fill('14');
    await page.getByRole('button', { name: 'Save program' }).click();
    await page.getByRole('tab', { name: 'Attendance' }).click();
    await page.getByLabel('Session to review').selectOption(String(latest.id));
    await expect(page.getByText('Attendance needed for 2 sessions')).toBeVisible();
    await page.getByRole('button', { name: 'Mark all present' }).click();
    const participant = (name: string) => page.getByRole('group', { name, exact: true });
    await participant('Correction Student').getByRole('button', { name: 'Absent' }).click();
    await page.getByLabel('Substitute student').selectOption('export');
    await page.getByRole('button', { name: 'Add substitute' }).click();
    await participant('Export Student').getByRole('button', { name: 'Present' }).click();
    await page.getByLabel('Session held').check();
    await expect(page.getByLabel('People reached')).toHaveCount(0);
    await page.getByLabel('Impact notes').fill('Students built a line-following robot');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => window.innerWidth),
    );
    await page.getByRole('button', { name: 'Save and approve hours' }).click();
    await expect(page.getByText('Attendance saved.')).toBeVisible();
    expect(await hours()).toBe(baseline + 2);
    await page.reload();
    await openAttendance();
    await expect(page.getByText('Attendance needed for 1 session')).toBeVisible();
    await expect(page.getByText('4 volunteer hours')).toBeVisible();
    await expect(page.getByText('14 people reached')).toBeVisible();
    const matrix = page.getByRole('table', { name: 'Attendance matrix' });
    const correction = matrix.getByRole('row', { name: /Correction Student/ });
    await expect(correction).toContainText('Absent');
    await expect(correction).toContainText('Unmarked');

    const approved = await (await page.request.get(roll)).json();
    const approvedId = approved.participants.find(
      (person: { userId: string }) => person.userId === 'credit-student',
    ).attendanceId;
    expect(approvedId).toEqual(expect.any(Number));

    // An authorized correction reverses the student's season credit, but never the substitute's.
    await participant('Credit Student').getByRole('button', { name: 'Excused' }).click();
    await page.getByLabel('Reason for changes').fill('Verified absence with the school');
    await page.getByRole('button', { name: 'Save attendance', exact: true }).click();
    await expect(matrix.getByRole('row', { name: /Credit Student/ })).toContainText('Excused');
    await expect(page.getByText('2 volunteer hours')).toBeVisible();
    expect(await hours()).toBe(baseline);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export impact CSV' }).click();
    const csv = await readFile(await (await downloading).path(), 'utf8');
    expect(csv).toContain('"true","1","1","1","0","2","Students built a line-following robot"');
    const audit = await (await page.request.get(roll)).json();
    expect(audit.history).toContainEqual(
      expect.objectContaining({
        userId: 'credit-student',
        actorName: 'Fixture Mentor',
        reason: 'Verified absence with the school',
      }),
    );
    const untouched = await (await page.request.get(`/api/outreach/${previous.id}/roll`)).json();
    expect(untouched.participants).toHaveLength(2);
    expect(untouched.participants).toMatchObject([{ outcome: null }, { outcome: null }]);

    expect((await student.request.get(roll)).status()).toBe(403);
    const forged = await student.request.put(roll, {
      data: { marks: [{ userId: 'credit-student', outcome: 'present' }], approve: true },
    });
    expect(forged.status()).toBe(403);
    const credit = await page.request.post(`/api/outreach/${latest.id}/participants/edit/credit`, {
      data: {
        checkedInAt: latest.startsAt,
        checkedOutAt: latest.endsAt,
        reason: 'Invalid credit for absence',
      },
    });
    expect(credit.status()).toBe(409);
    const restore = {
      marks: [{ userId: 'credit-student', outcome: 'present' }],
      reason: 'Verified the arrival log',
      approve: true,
    };
    const stale = await page.request.put(roll, { data: { ...restore, version: approved.version } });
    expect(stale.status()).toBe(409);
    expect(await hours()).toBe(baseline);
    for (let attempt = 0; attempt < 2; attempt++) {
      const restored = await page.request.put(roll, { data: restore });
      expect(restored.ok(), await restored.text()).toBe(true);
    }
    const final = await (await page.request.get(roll)).json();
    expect(final.participants).toContainEqual(
      expect.objectContaining({
        userId: 'credit-student',
        outcome: 'present',
        attendanceId: approvedId,
      }),
    );
    await page.getByLabel('Session to review').selectOption(String(previous.id));
    await page.getByLabel('Session held').check();
    await page.getByRole('button', { name: 'Save attendance', exact: true }).click();
    await expect(page.getByText('2 sessions held')).toBeVisible();
    await expect(page.getByText('14 people reached')).toBeVisible();
    await page.getByRole('button', { name: 'All programs' }).click();
    await expect(
      page.getByRole('region', { name: 'Season impact' }).getByText('14', { exact: true }),
    ).toBeVisible();
    expect(await hours()).toBe(baseline + 2);
  } finally {
    await student.close();
  }
});

test('outreach mentorship protects the roster and respects a single-session swap after membership ends', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'admin', { returnTo: '/outreach' });
  const student = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  const replacement = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(replacement, 'mobile-student', { returnTo: '/api/events' });
    const incoming = await (await replacement.request.get('/api/auth/get-session')).json();
    await signIn(student, 'credit-student', { returnTo: '/outreach' });
    const directory = '/api/outreach/programs';
    const program = {
      name: 'FTC mentoring',
      type: 'mentorship',
      partnerName: 'River Middle School',
      firstProgram: 'FTC',
      teamNumber: '12345',
      location: 'Workshop',
    };
    expect((await student.request.post(directory, { data: program })).status()).toBe(403);
    const created = await page.request.post(directory, { data: program });
    expect(created.status(), await created.text()).toBe(201);
    const { id } = await created.json();
    const path = `${directory}/${id}`;
    const now = Date.now();
    const day = (n: number) => new Date(now + n * 86_400_000).toISOString().slice(0, 10);
    const range = { startsOn: day(7), endsOn: day(35) };
    const roster = { ...range, role: 'regular', userId: 'credit-student' };
    expect((await student.request.post(`${path}/roster`, { data: roster })).status()).toBe(403);
    const member = await page.request.post(`${path}/roster`, { data: roster });
    expect(member.status(), await member.text()).toBe(201);
    const schedule = {
      ...range,
      days: [new Date(range.startsOn).getUTCDay()],
      intervalWeeks: 2,
      startsAt: '15:00',
      endsAt: '17:00',
      location: program.location,
      capacity: 1,
      leadMinutes: 60,
    };
    const publish = () => page.request.post(`${path}/schedules`, { data: schedule });
    const published = await publish();
    expect(await published.json()).toMatchObject({
      dates: [day(7), day(21), day(35)],
      published: 3,
    });
    const overlap = await page.request.post(`${path}/schedules`, {
      data: { ...schedule, capacity: 2 },
    });
    expect(overlap.status()).toBe(409);
    const extra = await page.request.post(`${path}/roster`, {
      data: { ...roster, userId: 'export' },
    });
    expect(extra.status()).toBe(409);
    const staffView = await (await page.request.get(directory)).json();
    expect(
      staffView.memberships.filter((m: { programId: number }) => m.programId === id),
    ).toMatchObject([{ userId: roster.userId }]);
    const privateView = await (await student.request.get(directory)).json();
    expect(privateView).toMatchObject({ marks: [], memberships: [], students: [] });
    expect(privateView.programs).toContainEqual(
      expect.objectContaining({ id, teamNumber: '12345' }),
    );
    const sessions = async () => {
      const listing = await (await student.request.get('/api/outreach')).json();
      return listing.opportunities.filter((event: { programId: number }) => event.programId === id);
    };
    const [first, middle, last] = await sessions();
    const programCards = student.getByRole('article', { name: program.name, exact: true });
    const openStudentSchedule = async () => {
      await student.goto('/outreach');
      await showCommitments(student);
      await expect(programCards).toHaveCount(3);
      await programCards.first().getByRole('button', { name: 'View program' }).click();
      await expect(student).toHaveURL(`/outreach?tab=programs&programId=${id}`);
      const programs = student.getByRole('tabpanel', { name: 'Programs' });
      await expect(programs.getByRole('heading', { name: program.name })).toBeVisible();
    };
    await openStudentSchedule();
    const swapPanels = student.getByRole('region', { name: 'Swap requests' });
    await expect(swapPanels).toHaveCount(3);
    const swapPath = `/api/outreach/${middle.id}/swaps`;
    const swapData = { incomingUserId: incoming.user.id };
    const firstOffer = await student.request.post(swapPath, { data: swapData });
    expect(firstOffer.ok(), await firstOffer.text()).toBe(true);
    const { id: expiredId } = await firstOffer.json();
    const acceptExpired = () =>
      replacement.request.post(`${swapPath}/${expiredId}/accept`, writeOrigin);

    await page.getByRole('tab', { name: /Programs/ }).click();
    await page.getByRole('button', { name: program.name, exact: true }).click();
    await page.getByRole('button', { name: 'Edit program' }).click();
    const allowSwaps = page.getByRole('checkbox', { name: 'Allow volunteer swaps' });
    await expect(allowSwaps).toBeChecked();
    await allowSwaps.uncheck();
    await page.getByRole('button', { name: 'Save program' }).click();
    await expect(page.getByText('Volunteer swaps are disabled for this program.')).toBeVisible();

    await student.goto('/outreach');
    await showCommitments(student);
    await expect(programCards.getByText('Swap expired')).toBeVisible();
    await expect(programCards.getByRole('button', { name: 'Request swap' })).toHaveCount(0);
    await openStudentSchedule();
    await expect(student.getByText('Volunteer swaps are disabled for this program.')).toBeVisible();
    await expect(student.getByRole('button', { name: 'Request swap' })).toHaveCount(0);
    expect((await student.request.get(`/api/outreach/${first.id}/swap-candidates`)).status()).toBe(
      409,
    );
    expect((await student.request.post(swapPath, { data: swapData })).status()).toBe(409);
    expect((await acceptExpired()).status()).toBe(409);

    await page.getByRole('button', { name: 'Edit program' }).click();
    await expect(allowSwaps).not.toBeChecked();
    await allowSwaps.check();
    await page.getByRole('button', { name: 'Save program' }).click();
    await expect(page.getByRole('button', { name: 'Edit program' })).toBeVisible();
    expect((await acceptExpired()).status()).toBe(409);
    await openStudentSchedule();
    const session = swapPanels.filter({ hasText: 'Swap expired' });
    await session.getByRole('button', { name: 'Request swap' }).click();
    await session.getByLabel('Replacement').selectOption(incoming.user.id);
    await session.getByRole('button', { name: 'Send swap request' }).click();
    await expect(swapPanels.getByText(/Waiting for .* to accept/)).toBeVisible();
    const end = await page.request.post(
      `${path}/roster/${(await member.json()).id}/end`,
      writeOrigin,
    );
    expect(end.ok(), await end.text()).toBe(true);
    const offers = await (await replacement.request.get('/api/outreach')).json();
    const pending = offers.swaps.find(
      (offer: { eventId: number; status: string }) =>
        offer.eventId === middle.id && offer.status === 'pending',
    );
    expect(pending).toBeDefined();
    const assigned = async (eventId: number) => {
      const registrations = await (
        await page.request.get(`/api/outreach/${eventId}/participants`)
      ).json();
      return registrations
        .filter((p: { withdrawnAt: string | null }) => !p.withdrawnAt)
        .map((p: { userId: string }) => p.userId);
    };
    expect(await assigned(middle.id)).toEqual([roster.userId]);
    const accepted = await replacement.request.post(
      `/api/outreach/${middle.id}/swaps/${pending.id}/accept`,
      writeOrigin,
    );
    expect(accepted.ok(), await accepted.text()).toBe(true);
    const moved = await page.request.post(`${path}/sessions/${first.id}`, {
      data: { scope: 'one', cancel: false, date: day(8) },
    });
    expect(moved.ok(), await moved.text()).toBe(true);
    const changed = await page.request.post(`${path}/sessions/${middle.id}`, {
      data: { scope: 'all', cancel: false, location: 'Library' },
    });
    expect(changed.ok(), await changed.text()).toBe(true);
    expect(await (await publish()).json()).toMatchObject({ published: 0 });
    expect(await sessions()).toMatchObject([
      {
        id: first.id,
        startsAt: expect.stringMatching(`^${day(8)}`),
        registeredCount: 1,
        location: program.location,
      },
      { id: middle.id, withdrawnAt: expect.any(String), registeredCount: 1, location: 'Library' },
      { id: last.id, registeredCount: 1, location: 'Library' },
    ]);
    expect(await assigned(first.id)).toEqual([roster.userId]);
    expect(await assigned(middle.id)).toEqual([incoming.user.id]);
    expect(await assigned(last.id)).toEqual([roster.userId]);

    // Ending the membership only affects newly published dates. Students can still opt in.
    const additional = await page.request.post(`${path}/schedules`, {
      data: { ...schedule, startsAt: '18:00', endsAt: '20:00' },
    });
    expect(additional.ok(), await additional.text()).toBe(true);
    await student.goto('/outreach');
    // Three open dates, two commitments and one full date now covered by someone else.
    await expect(student.getByRole('heading', { name: /Open opportunities/ })).toBeVisible();
    await expect(programCards).toHaveCount(3);
    const allEvents = student.getByRole('checkbox', { name: 'Show all upcoming events' });
    await allEvents.check();
    await expect(programCards).toHaveCount(6);
    await allEvents.uncheck();
    await expect(programCards).toHaveCount(3);
    await programCards.first().getByRole('button', { name: 'View program' }).click();
    const choices = student.getByRole('main').getByRole('checkbox');
    await expect(choices).toHaveCount(3);
    await expect(student.getByRole('tab', { name: 'Roster' })).toHaveCount(0);
    await expect(student.getByRole('tab', { name: 'Attendance' })).toHaveCount(0);
    await choices.first().check();
    await choices.last().check();
    await student.getByRole('button', { name: 'Sign up for selected dates (2)' }).click();
    await expect(student.getByText('Registered', { exact: true })).toHaveCount(4);
    expect(
      (await sessions()).filter((s: { scheduleId: number }) => s.scheduleId !== first.scheduleId),
    ).toMatchObject([{ registeredCount: 1 }, { registeredCount: 0 }, { registeredCount: 1 }]);
    // Rejoining cannot reclaim an accepted swap. A separate offer expires when
    // its proposed replacement now has a spot of their own on the same date.
    const rejoin = await page.request.post(`${path}/roster`, {
      data: { ...roster, startsOn: day(21), endsOn: day(21) },
    });
    expect(rejoin.ok(), await rejoin.text()).toBe(true);
    expect(await assigned(middle.id)).toEqual([incoming.user.id]);
    const offer = await student.request.post(`/api/outreach/${first.id}/swaps`, {
      data: { incomingUserId: 'export' },
    });
    expect(offer.ok(), await offer.text()).toBe(true);
    const expanded = await page.request.post(`${path}/sessions/${first.id}`, {
      data: { scope: 'one', cancel: false, capacity: 2 },
    });
    expect(expanded.ok(), await expanded.text()).toBe(true);
    const cover = await page.request.post(`${path}/roster`, {
      data: { ...roster, userId: 'export', startsOn: day(8), endsOn: day(8) },
    });
    expect(cover.ok(), await cover.text()).toBe(true);
    const listing = await (await student.request.get('/api/outreach')).json();
    expect(listing.swaps).toContainEqual(
      expect.objectContaining({ id: (await offer.json()).id, status: 'expired' }),
    );
    expect((await assigned(first.id)).sort()).toEqual(['credit-student', 'export']);
    const paused = await page.request.put(path, { data: { ...program, status: 'paused' } });
    expect(paused.ok(), await paused.text()).toBe(true);
    expect((await publish()).status()).toBe(409);
  } finally {
    await Promise.all([student.close(), replacement.close()]);
  }
});

test('Team Admin changes the team time zone without rebuilding', async ({ page }) => {
  await signIn(page, 'admin', { returnTo: '/settings/time-zone' });
  const zone = page.getByLabel('Team time zone');
  await expect(zone).toHaveValue('America/New_York');
  try {
    await zone.selectOption('America/Chicago');
    await page.getByRole('button', { name: 'Save time zone' }).click();
    await expect(page.getByRole('status')).toContainText('Saved');
    await page.reload();
    await expect(zone).toHaveValue('America/Chicago');
    await page.goto('/events/schedule');
    await expect(page.getByText(/All times use America\/Chicago/)).toBeVisible();

    await page.goto('/attendance?q=Timezone+Student&from=2026-03-08&to=2026-03-08');
    const records = page.getByRole('row', { name: /Timezone Student/ });
    await expect(records).toHaveCount(2);
    await expect(records.nth(0)).toContainText('Mar 8, 2026');
    await expect(records.nth(0)).toContainText('11:59 PM');
    await expect(records.nth(1)).toContainText('Mar 8, 2026');
    await expect(records.nth(1)).toContainText('12:00 AM');

    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export attendance CSV' }).click();
    const csv = await readFile(await (await downloading).path(), 'utf8');
    const checkIns = csv
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((row) => row.split(',')[4]?.replace(/^"|"$/g, ''));
    expect(checkIns).toEqual(['2026-03-09T04:59:00.000Z', '2026-03-08T06:00:00.000Z']);
  } finally {
    await page.goto('/settings/time-zone');
    await zone.selectOption('America/New_York');
    await page.getByRole('button', { name: 'Save time zone' }).click();
    await expect(page.getByRole('status')).toContainText('Saved');
  }
});

test('a mentor cannot manage admission or invite another Discord user', async ({ page }) => {
  await signIn(page, 'mentor');
  await expect(page.getByRole('button', { name: 'Toggle navigation' })).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Admission settings' })).toHaveCount(0);
  const settings = '/api/access/admission';
  const invitations = `${settings}/invitations`;
  const discordId = '100000000000000018';
  expect((await page.request.get(settings)).status()).toBe(403);
  const changeServer = await page.request.put(`${settings}/server`, {
    data: { guildId: discordServers.second },
  });
  expect(changeServer.status()).toBe(403);
  expect((await page.request.get(`${settings}/oauth`)).status()).toBe(403);
  const stage = await page.request.put(`${settings}/oauth`, {
    data: { clientId: '100000000000000011', clientSecret: 'unauthorized' },
  });
  expect(stage.status()).toBe(403);
  expect((await page.request.put(settings, { data: { policy: 'invite' } })).status()).toBe(403);
  expect((await page.request.post(invitations, { data: { discordId } })).status()).toBe(403);
  expect((await page.request.delete(`${invitations}/${discordId}`, writeOrigin)).status()).toBe(
    403,
  );
});

test('students and leads can read only current meeting attendance', async ({
  page: admin,
  browser,
  baseURL,
}) => {
  const student = await browser.newPage({ baseURL });
  const lead = await browser.newPage({ baseURL });
  // Keep this display's login budget separate from the password rotation and phone workflows.
  const display = await browser.newPage({
    baseURL,
    extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.208' },
  });
  const records = '/api/attendance/records';
  const current = `${records}/current-meeting`;
  try {
    expect((await student.request.get(current)).status()).toBe(401);
    await student.context().addCookies([storedSessionCookie('suspended-fixture', baseURL!)]);
    expect((await student.request.get(current)).status()).toBe(401);
    await student.context().clearCookies();
    await signIn(admin, 'admin');
    await signIn(student, 'credit-student');
    await signIn(lead, 'progress-leader');
    const seasons = await (await admin.request.get('/api/seasons')).json();
    const now = Date.now();
    const start = new Date(now - 1_000).toISOString();
    const end = new Date(now + 60 * 60_000).toISOString();
    const created = await admin.request.post('/api/events', {
      ...writeOrigin,
      data: {
        seasonId: seasons.currentSeasonId,
        name: 'Attendance visibility rehearsal',
        location: 'Workshop',
        startsAt: start,
        endsAt: end,
        eventType: 'meeting',
        hourCategory: 'meeting',
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const meeting = await created.json();
    try {
      for (const viewer of [student, lead]) {
        await openDashboardPage(viewer, 'Attendance');
        await expect(
          viewer.getByRole('heading', { name: 'Current meeting attendance' }),
        ).toBeVisible();
        await expect(
          viewer.getByRole('main').getByText('Credit Student', { exact: true }).locator('..'),
        ).toContainText('Not signed in');
        await expect(viewer.getByRole('button', { name: 'Add record' })).toHaveCount(0);
        await expect(viewer.getByRole('button', { name: 'Export attendance CSV' })).toHaveCount(0);
        for (const path of [
          records,
          `${records}/export`,
          `${records}/present?at=2025-01-15T00:00:00Z`,
          `${records}/1/history`,
        ]) {
          expect((await viewer.request.get(path)).status()).toBe(403);
        }
        expect(
          (
            await viewer.request.post(records, { ...writeOrigin, data: { userId: 'mentor' } })
          ).status(),
        ).toBe(403);
        expect(
          (
            await viewer.request.patch(`${records}/1`, {
              ...writeOrigin,
              data: { reason: 'Unauthorized edit' },
            })
          ).status(),
        ).toBe(403);
        const response = await viewer.request.get(
          `${current}?at=2025-01-15T00:00:00Z&seasonId=999&userId=mentor`,
        );
        expect(response.ok()).toBe(true);
        const snapshot = await response.json();
        expect(snapshot.activeMeeting).toBe(true);
        expect(snapshot.members.every((member: { signedIn: boolean }) => !member.signedIn)).toBe(
          true,
        );
        expect(snapshot.members).toContainEqual({ name: 'Credit Student', signedIn: false });
        expect(
          snapshot.members.every(
            (member: object) => Object.keys(member).sort().join(',') === 'name,signedIn',
          ),
        ).toBe(true);
      }
      const password = 'visibility-test-password';
      expect(
        (
          await admin.request.put('/api/settings/attendance/display-password', {
            data: { password },
          })
        ).status(),
      ).toBe(204);
      await display.goto('/attendance/display');
      await display.getByLabel('Display password').fill(password);
      await display.getByRole('button', { name: 'Unlock display' }).click();
      const code = display.locator('[aria-live="polite"]').filter({ hasText: /^\d{4}$/ });
      await expect(code).toBeVisible();
      await expect(display.getByText(/New code in (?:[5-9]|[1-9]\d+)s/)).toBeVisible();
      const checkIn = await student.request.post('/api/attendance/check-in', {
        ...writeOrigin,
        data: { code: await code.innerText() },
      });
      expect(checkIn.ok(), await checkIn.text()).toBe(true);
      await lead.bringToFront();
      await expect(
        lead
          .getByText('Credit Student', { exact: true })
          .locator('..')
          .getByText('Signed in', { exact: true }),
      ).toBeVisible();
      await expect(display.getByText(/New code in (?:[5-9]|[1-9]\d+)s/)).toBeVisible();
      expect(
        (
          await student.request.post('/api/attendance/check-out', {
            ...writeOrigin,
            data: { code: await code.innerText() },
          })
        ).ok(),
      ).toBe(true);
      await expect(
        lead
          .getByText('Credit Student', { exact: true })
          .locator('..')
          .getByText('Not signed in', { exact: true }),
      ).toBeVisible();
      const afterCheckout = await (await lead.request.get(current)).json();
      expect(afterCheckout.members).toContainEqual({ name: 'Credit Student', signedIn: false });
      const membership = await (await lead.request.get('/api/roster/me')).json();
      const membershipPath = `/api/roster/members/${membership.id}`;
      expect(
        (
          await admin.request.post(`${membershipPath}/remove`, {
            ...writeOrigin,
            data: { reason: 'Verify attendance read revocation' },
          })
        ).ok(),
      ).toBe(true);
      try {
        expect((await lead.request.get(current)).status()).toBe(403);
        await expect(
          lead.getByText('Live attendance is unavailable. Retrying automatically…'),
        ).toBeVisible();
        await expect(lead.getByText('Credit Student', { exact: true })).toHaveCount(0);
      } finally {
        expect((await admin.request.post(`${membershipPath}/restore`, writeOrigin)).ok()).toBe(
          true,
        );
      }
      await openDashboardPage(admin, 'Attendance');
      await expect(admin.getByRole('button', { name: 'Add record' })).toBeVisible();
    } finally {
      expect((await admin.request.delete(`/api/events/${meeting.id}`, writeOrigin)).ok()).toBe(
        true,
      );
    }
    await lead.reload();
    await expect(lead.getByText('No active meeting.')).toBeVisible();
  } finally {
    await Promise.all([student.close(), lead.close(), display.close()]);
  }
});

// Switching policy revokes other sessions, including the rollover fixtures. Run this after tests that rely on seeded sessions.
test('first Discord attendance creates the same account used on the portal', async ({
  page,
  browser,
  baseURL,
}) => {
  const display = await browser.newPage({ baseURL });
  try {
    await signIn(display, 'admin');
    const response = await display.request.put('/api/settings/attendance/display-password', {
      data: { password: 'bot-test-password' },
    });
    expect(response.status()).toBe(204);
    await display.goto('/attendance/display');
    await display.getByLabel('Display password').fill('bot-test-password');
    await display.getByRole('button', { name: 'Unlock display' }).click();
    const displayedCode = display.locator('[aria-live="polite"]').filter({ hasText: /^\d{4}$/ });
    await expect(displayedCode).toBeVisible();
    const checkIn = async (guild: string, invited = false) =>
      (
        await page.request.post('http://127.0.0.1:43171/e2e/bot-signin', {
          ...writeOrigin,
          params: { code: await displayedCode.innerText(), guild, invited },
        })
      ).json();
    expect(await checkIn(discordServers.second)).toEqual({ error: 'Guild membership required' });
    expect(await checkIn(discordServers.original)).toEqual({ created: true });
    expect(await checkIn(discordServers.original)).toEqual({ error: 'User is already signed in' });
    await signIn(page, 'bot-student', { landingPage: '/onboarding' });
    const session = await page.request.get('/api/attendance/session');
    expect(await session.json()).toEqual({ checkedInAt: expect.any(String) });

    const settings = '/api/access/admission';
    const setPolicy = async (policy: string) => {
      expect((await display.request.put(settings, { data: { policy } })).ok()).toBe(true);
    };
    await setPolicy('invite');
    try {
      expect(await checkIn(discordServers.original, true)).toEqual({ error: 'Admission denied' });
      const invite = await display.request.post(`${settings}/invitations`, {
        data: { discordId: '100000000000000089' },
      });
      expect(invite.ok()).toBe(true);
      expect(await checkIn(discordServers.second, true)).toEqual({ created: true });
    } finally {
      await setPolicy('guild');
    }
  } finally {
    await display.context().close();
  }
});

test('a Team Admin switches admission from Discord server membership to invitations and back', async ({
  page,
  browser,
  baseURL,
}) => {
  const outsider = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  const uninvited = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  const denied = /\/auth\?error=/;
  const membershipPath = '/api/roster/me';
  const outsiderId = '100000000000000018';
  const guildMemberId = '100000000000000019';

  async function outsiderGuildChecks(): Promise<number> {
    const response = await page.request.get('http://127.0.0.1:43171/e2e/outsider-guild-checks');
    return response.json();
  }

  async function issueInvitation(discordId: string) {
    await page.getByLabel('Discord user ID').fill(discordId);
    await page.getByRole('button', { name: 'Invite', exact: true }).click();
    await expect(page.getByText(discordId, { exact: true })).toBeVisible();
  }

  try {
    await signIn(outsider, 'outsider', { landingPage: denied });
    expect((await outsider.request.get(membershipPath)).status()).toBe(401);

    const checksBeforeInvitations = await outsiderGuildChecks();
    expect(checksBeforeInvitations).toBeGreaterThan(0);
    await signIn(page, 'admin');
    await openDashboardPage(page, 'Admission settings');
    await expect(page).toHaveURL('/settings/admission');
    const guild = page.getByRole('radio', { name: 'Discord server membership' });
    const invite = page.getByRole('radio', { name: 'Invitation only' });
    const save = page.getByRole('button', { name: 'Save policy' });
    await expect(guild).toBeChecked();
    await invite.click();
    await save.click();

    // A guild member without a valid invitation cannot use the old admission rule.
    await issueInvitation(guildMemberId);
    await page.getByRole('button', { name: 'Revoke' }).click();
    await expect(page.getByText(guildMemberId, { exact: true })).toHaveCount(0);
    await signIn(uninvited, 'uninvited', { landingPage: denied });
    await expect(
      uninvited.getByRole('main').getByText('Ask a Team Admin to invite your Discord user ID.'),
    ).toBeVisible();
    expect((await uninvited.request.get(membershipPath)).status()).toBe(401);

    await issueInvitation(outsiderId);
    await page.reload();
    await expect(invite).toBeChecked();
    await expect(page.getByText(outsiderId, { exact: true })).toBeVisible();
    await signIn(outsider, 'outsider', { returnTo: membershipPath });
    const membership = await (await outsider.request.get(membershipPath)).json();
    expect(membership).toMatchObject({
      role: 'student',
      state: 'active',
      studentExperience: 'rookie',
    });
    // The admin still sees a pending row from before the sign-in.
    await page.getByRole('button', { name: 'Revoke' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: /already accepted.*suspend/i }),
    ).toBeVisible();
    await page.reload();
    await expect(invite).toBeChecked();
    await expect(page.getByText(outsiderId, { exact: true })).toHaveCount(0);

    // A consumed invitation leaves the same local user approved for future sign-ins.
    const logout = await outsider.request.post('/api/auth/sign-out', {
      headers: { origin: baseURL! },
    });
    expect(logout.ok()).toBe(true);
    expect((await outsider.request.get(membershipPath)).status()).toBe(401);
    await signIn(outsider, 'outsider', { returnTo: membershipPath });
    expect(await (await outsider.request.get(membershipPath)).json()).toEqual(membership);

    expect(await outsiderGuildChecks()).toBe(checksBeforeInvitations);
    const promoted = await page.request.patch(`/api/roster/members/${membership.id}`, {
      data: { role: 'team_admin' },
    });
    expect(promoted.ok()).toBe(true);
    const deniedSwitch = await outsider.request.put('/api/access/admission', {
      data: { policy: 'guild' },
    });
    expect(deniedSwitch.status()).toBe(403);
    await page.reload();
    await expect(invite).toBeChecked();
    await guild.click();
    await save.click();
    await expect(page.getByLabel('Discord user ID')).toBeHidden();
    expect((await outsider.request.get(membershipPath)).status()).toBe(401);
    await page.reload();
    await expect(guild).toBeChecked();
    // The other Team Admin only had an invitation and cannot sign in under the guild rule.
    const suspend = await page.request.post('/api/access/users/admin/suspend', { data: {} });
    expect(suspend.status()).toBe(409);
    expect((await page.request.get('/api/access/admission')).status()).toBe(200);
    const checksAfterSwitch = await outsiderGuildChecks();
    await signIn(outsider, 'outsider', { landingPage: denied });
    expect((await outsider.request.get(membershipPath)).status()).toBe(401);
    expect(await outsiderGuildChecks()).toBeGreaterThan(checksAfterSwitch);
  } finally {
    await Promise.all([outsider.close(), uninvited.close()]);
  }
});

test('guild admission denial invalidates a former member as a backup Team Admin', async ({
  page,
  browser,
  baseURL,
}) => {
  const backup = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  try {
    await signIn(page, 'admin');
    await signIn(backup, 'member', { returnTo: '/api/roster/me' });
    const membership = await (await backup.request.get('/api/roster/me')).json();
    const promoted = await page.request.patch(`/api/roster/members/${membership.id}`, {
      data: { role: 'team_admin' },
    });
    expect(promoted.ok()).toBe(true);
    expect((await backup.request.get('/api/access/admission')).status()).toBe(200);
    const logout = await backup.request.post('/api/auth/sign-out', {
      headers: { origin: baseURL! },
    });
    expect(logout.ok()).toBe(true);
    await signIn(backup, 'departed', {
      landingPage: /\/auth\?error=discord_guild_membership_required/,
    });
    expect((await backup.request.get('/api/access/admission')).status()).toBe(401);
    const suspend = await page.request.post('/api/access/users/admin/suspend', { data: {} });
    expect(suspend.status()).toBe(409);
    expect((await page.request.get('/api/access/admission')).status()).toBe(200);
  } finally {
    await backup.close();
  }
});

test('a Team Admin changes the Discord server only after membership verification', async ({
  page,
  browser,
  baseURL,
}) => {
  const mentor = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  const newcomer = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  const { original, second, inaccessible } = discordServers;
  const server = page.getByLabel('Discord server ID');
  const membership = '/api/roster/me';
  const denied = /\/auth\?error=discord_guild_membership_required/;

  async function saveServer(guildId: string, status: number) {
    await server.fill(guildId);
    const response = page.waitForResponse(
      (res) =>
        res.url().endsWith('/api/access/admission/server') && res.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: 'Save server' }).click();
    expect((await response).status()).toBe(status);
    if (status === 200) await expect(page.getByText('Discord server saved.')).toBeVisible();
  }

  try {
    await signIn(page, 'admin');
    await expect(page.getByRole('link', { name: 'Discord', exact: true })).toBeVisible();
    await openDashboardPage(page, 'Discord');
    await expect(page).toHaveURL('/settings/discord');
    await expect(server).toHaveValue(original);
    await signIn(mentor, 'mentor', { returnTo: membership });
    await signIn(newcomer, 'second-server-student', { landingPage: denied });

    await saveServer(inaccessible, 403);
    await expect(page.getByRole('region', { name: 'Sign-in' }).getByRole('alert')).toBeVisible();
    await page.reload();
    await expect(server).toHaveValue(original);
    expect((await mentor.request.get(membership)).status()).toBe(200);
    const logout = await mentor.request.post('/api/auth/sign-out', {
      headers: { origin: baseURL! },
    });
    expect(logout.ok()).toBe(true);
    await signIn(mentor, 'mentor', { returnTo: membership });

    await saveServer(second, 200);
    await page.reload();
    await expect(server).toHaveValue(second);
    expect((await mentor.request.get(membership)).status()).toBe(401);
    await signIn(mentor, 'mentor', { landingPage: denied });
    await signIn(newcomer, 'second-server-student', { returnTo: membership });
    const joined = await newcomer.request.get(membership);
    expect(await joined.json()).toMatchObject({ role: 'student', state: 'active' });

    await saveServer(original, 200);
    await page.reload();
    await expect(server).toHaveValue(original);
    expect((await newcomer.request.get(membership)).status()).toBe(401);
    await signIn(mentor, 'mentor', { returnTo: membership });
    expect((await mentor.request.get(membership)).status()).toBe(200);
  } finally {
    await Promise.all([mentor.close(), newcomer.close()]);
  }
});

// Run last. Confirmation changes the OAuth client for the entire installation.
test('a Team Admin stages Discord OAuth credentials without exposing the secret', async ({
  page,
  request,
  baseURL,
}) => {
  const endpoint = '/api/access/admission/oauth';
  const clientId = '100000000000000010';
  const pendingClientId = '100000000000000011';
  const clientSecret = 'synthetic-new-client-secret';
  await signIn(page, 'admin', { returnTo: '/settings/discord' });
  const secret = page.getByLabel(/client secret/i);
  await expect(secret).toHaveValue('');
  await page.getByLabel(/client ID/i).fill(pendingClientId);
  await secret.fill(clientSecret);
  let stageResponse: unknown;
  await page.route(
    `**${endpoint}`,
    async (route) => {
      // The form leaves successful response bodies unread. Inspect the actual API reply.
      const response = await route.fetch();
      stageResponse = await response.json();
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Stage credentials' }).click();
  const staged = {
    clientId,
    pendingClientId,
    loadedClientId: clientId,
    pendingLoaded: false,
    activeLoaded: true,
  };
  await expect(page.getByRole('status').filter({ hasText: 'Restart the API' })).toBeVisible();
  expect(stageResponse).toEqual(staged);
  await expect(secret).toHaveCount(0);
  await page.reload();
  expect(await (await page.request.get(endpoint)).json()).toEqual(staged);
  await expect(page.getByRole('status').filter({ hasText: 'Restart the API' })).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain(clientSecret);
  expect(html).not.toContain('test-client-secret');

  // Use a second API process to exercise loading the encrypted credentials at startup.
  const api = fork(new URL('./dist/browser-api.js', import.meta.url), {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  try {
    const [origin] = await Promise.race([
      once(api, 'message', { signal: AbortSignal.timeout(15000) }),
      once(api, 'exit').then(([code]) => {
        throw new Error(`Restarted API exited with ${code}`);
      }),
    ]);
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const loaded = await page.request.get(origin + endpoint);
    expect(await loaded.json()).toEqual({
      ...staged,
      loadedClientId: pendingClientId,
      pendingLoaded: true,
      activeLoaded: false,
    });

    // A fresh OAuth round trip through the restarted API confirms the replacement.
    const start = await request.post(`${origin}/api/auth/sign-in/social`, {
      data: { provider: 'discord', callbackURL: baseURL, disableRedirect: true },
      headers: { origin: baseURL! },
    });
    expect(start.status()).toBe(200);
    const authorization = new URL((await start.json()).url);
    expect(authorization.searchParams.get('client_id')).toBe(pendingClientId);
    const callback = new URL('/api/auth/callback/discord', origin);
    callback.searchParams.set('state', authorization.searchParams.get('state')!);
    callback.searchParams.set('code', 'admin');
    const login = await request.get(callback.href, { maxRedirects: 0 });
    expect(login.status()).toBe(302);
    expect((await page.request.get(endpoint)).status()).toBe(401);
    const confirmed = await request.get(origin + endpoint);
    expect(await confirmed.json()).toEqual({
      clientId: pendingClientId,
      pendingClientId: null,
      loadedClientId: pendingClientId,
      pendingLoaded: false,
      activeLoaded: true,
    });
  } finally {
    api.kill();
  }
});
