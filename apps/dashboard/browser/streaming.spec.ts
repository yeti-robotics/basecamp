import { randomUUID } from 'node:crypto';
import { type BrowserContext, expect, test } from '@playwright/test';

async function setup(context: BrowserContext, options: Record<string, string> = {}) {
  await context.addCookies(
    Object.entries({
      'better-auth.session_token': 'stream',
      'stream-run': randomUUID(),
      ...options,
    }).map(([name, value]) => ({ name, value, domain: '127.0.0.1', path: '/' })),
  );
}

async function timings(
  context: BrowserContext,
): Promise<{ path: string; ms: number; finishedAt: number }[]> {
  return (await context.request.get('http://127.0.0.1:43173/timings')).json();
}

const cases = [
  [
    '/settings/google',
    'integrations/google',
    'Google Sheets',
    '#spreadsheet-url',
    'Loading Google Sheets settings',
  ],
  [
    '/settings/discord',
    'access/admission/oauth',
    '#discord-server-id',
    '#discord-client-id',
    'Loading OAuth credentials',
  ],
  [
    '/settings/discord',
    'access/admission',
    '#bot-enabled',
    '#discord-server-id',
    'Loading sign-in settings',
  ],
  [
    '/settings/discord',
    'settings/bot',
    '#discord-server-id',
    '#bot-enabled',
    'Loading bot settings',
  ],
  [
    '/',
    'attendance/overview',
    '[data-slot=dashboard-shell]',
    '#dashboard-heading',
    'Loading your dashboard',
  ],
  ['/', 'attendance/session', '#dashboard-heading', '#facility-code', 'Loading your session'],
  ['/my-attendance', 'attendance/session', '#my-hours', '#facility-code', 'Loading your session'],
  ['/my-attendance', 'attendance/overview', '#my-history', '#my-hours', 'Loading meeting hours'],
  [
    '/my-attendance',
    'attendance/records/mine',
    '#my-hours',
    '#my-history',
    'Loading attendance history',
  ],
  [
    '/my-attendance',
    'attendance/absence-requests',
    '#my-history',
    '#my-absences',
    'Loading absence requests',
  ],
  [
    '/reports/member-progress',
    'attendance/absence-requests/pending',
    '0 active',
    'No pending requests.',
    'Loading pending requests',
  ],
  [
    '/attendance',
    'roster/current',
    'Export attendance CSV',
    'Add record',
    'Loading editor options',
  ],
  [
    '/outreach',
    'attendance/overview',
    'Upcoming',
    'Season outreach progress',
    'Loading outreach progress',
  ],
  [
    '/outreach?tab=programs',
    'outreach/programs',
    'Upcoming',
    'Outreach programs',
    'Loading programs',
  ],
] as const;

for (const [route, resource, sibling, section, fallback] of cases) {
  test(`${route} streams ${resource} on direct navigation`, async ({ page, context }) => {
    const path = `/api/${resource}`;
    await setup(context, {
      slow: encodeURIComponent(path),
      'discord-admin': String(route.startsWith('/settings/')),
    });
    // Observe the document before hydration. Waiting for load would miss streamed fallbacks.
    await page.addInitScript(
      (names) => {
        function observe() {
          const main = document.querySelector('main');
          if (main)
            for (const name of names) {
              if (performance.getEntriesByName(name).length) continue;
              if (
                name.startsWith('#') || name.startsWith('[')
                  ? document.querySelector(name)?.getClientRects().length
                  : main.innerText.includes(name)
              ) {
                performance.mark(name);
              }
            }
          if (performance.getEntriesByName(names[1]!).length === 0) requestAnimationFrame(observe);
        }
        requestAnimationFrame(observe);
      },
      [sibling, section, fallback],
    );
    await page.goto(route, { waitUntil: 'commit' });
    await page.waitForFunction((name) => performance.getEntriesByName(name).length, section, {
      timeout: 15000,
    });
    await page.waitForLoadState();
    const marks = await page.evaluate(
      (names) =>
        names.map((name) => Math.round(performance.getEntriesByName(name)[0]?.startTime ?? -1)),
      [sibling, section, fallback],
    );
    const log = await timings(context);
    const origin = await page.evaluate(() => performance.timeOrigin);
    console.log(
      route,
      resource,
      'sibling, section, fallback (ms)',
      marks,
      'API',
      JSON.stringify(log),
    );
    expect(marks[0]).toBeGreaterThan(0);
    expect(marks[2]).toBeGreaterThan(0);
    expect(marks[1]).toBeGreaterThan(Math.max(marks[0]!, marks[2]!));
    const delayed = log.filter((item) => item.path === path);
    expect(delayed).toHaveLength(1);
    expect(Math.max(marks[0]!, marks[2]!)).toBeLessThan(delayed[0]!.finishedAt - origin);
    const membershipGate = route.startsWith('/settings/')
      ? '/api/roster/profile'
      : '/api/roster/me';
    for (const gate of ['/api/auth/get-session', '/api/seasons', membershipGate]) {
      expect(log.filter((item) => item.path === gate)).toHaveLength(1);
    }
    if (route === '/outreach')
      expect(log.some((item) => item.path === '/api/outreach/programs')).toBe(false);
  });
}

for (const [route, protectedPath, denied] of [
  ['/settings/google', '/api/integrations/google', 'Only Team Admins'],
  [
    '/reports/member-progress',
    '/api/attendance/absence-requests/pending',
    'This report is available',
  ],
  ['/attendance', '/api/roster/current', 'Attendance management is for mentors'],
  ['/outreach?tab=programs', '/api/outreach/programs', 'Upcoming'],
] as const) {
  test(`${route} skips protected reads on denial`, async ({ page, context }) => {
    await setup(context, { denied: 'true' });
    await page.goto(route);
    await expect(page.getByRole('main')).toContainText(denied);
    expect((await timings(context)).map((item) => item.path)).not.toContain(protectedPath);
  });
}

for (const [route, path, interval, control] of [
  ['/settings/google', '/api/integrations/google', 30000, '#spreadsheet-url'],
  ['/my-attendance', '/api/attendance/session', 15000, '#facility-code'],
  [
    '/attendance/present',
    '/api/attendance/records/present',
    5000,
    'button[aria-label^="Live now"]',
  ],
  ['/attendance', '/api/attendance/records/current-meeting', 5000, '#current-meeting-heading'],
  ['/settings/discord', '/api/settings/bot', 1000, '#bot-enabled'],
] as const) {
  test(`${route} seeds one visible poll and pauses while hidden`, async ({ page, context }) => {
    await setup(context, {
      'discord-admin': String(route.startsWith('/settings/')),
      'attendance-reader': String(route === '/attendance'),
    });
    await page.clock.install();
    let reads = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === path) reads++;
    });
    await page.goto(route);
    await expect(page.locator(control)).toBeVisible();
    // Exercise the same visibility signal as switching tabs in headed Chromium.
    async function visibility(state: 'visible' | 'hidden') {
      await page.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value });
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      }, state);
    }
    await page.waitForFunction(
      () =>
        document.querySelector('[data-slot=sidebar-trigger]')?.getAttribute('disabled') === null,
    );
    await visibility('hidden');
    await page.clock.fastForward(interval * 2);
    expect(reads).toBe(0);
    const resumed = page.waitForResponse((response) => new URL(response.url()).pathname === path);
    await visibility('visible');
    await resumed;
    expect(reads).toBe(1);
    const next = page.waitForResponse((response) => new URL(response.url()).pathname === path);
    await page.clock.fastForward(interval + 100);
    await next;
    expect(reads).toBe(2);
    expect((await timings(context)).filter((item) => item.path === path)).toHaveLength(3);
  });
}

test('keeps dashboard check-in usable when the overview response is malformed', async ({
  page,
  context,
}) => {
  await setup(context, { 'malformed-overview': 'true' });
  await page.goto('/');
  await expect(page.locator('#facility-code')).toBeEditable();
  await page.locator('#facility-code').fill('1234');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
});

test('retries the requested historical roster after a server failure', async ({
  page,
  context,
}) => {
  await setup(context);

  await page.goto('/roster?seasonId=1');
  await expect(page.getByText("That season's roster could not be loaded")).toBeVisible();
  await expect(page.getByRole('region', { name: 'Season roster' })).toHaveCount(0);

  const retry = page.waitForRequest(
    (request) => request.isNavigationRequest() && new URL(request.url()).search === '?seasonId=1',
  );
  await page.getByRole('button', { name: 'Reload roster' }).click();
  await retry;
  await expect(page).toHaveURL('/roster?seasonId=1');
  await expect(page.getByText("That season's roster could not be loaded")).toHaveCount(0);
  await expect(
    page.getByText('Past season · admins can correct historical assignments'),
  ).toBeVisible();
  expect((await timings(context)).filter(({ path }) => path === '/api/roster/view')).toHaveLength(
    2,
  );
});

test('shows an error instead of the current roster for a missing season', async ({
  page,
  context,
}) => {
  await setup(context);

  await page.goto('/roster?seasonId=99');
  await expect(page).toHaveURL('/roster?seasonId=99');
  await expect(page.getByText("That season's roster could not be loaded")).toBeVisible();
  await expect(page.getByRole('region', { name: 'Season roster' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reload roster' })).toBeEnabled();
});

test('enables outreach and impersonation controls after hydration', async ({ page, context }) => {
  await setup(context, { impersonating: 'true' });

  let releaseScripts = () => {};
  const scriptsReady = new Promise<void>((resolve) => {
    releaseScripts = resolve;
  });
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await scriptsReady;
    await route.continue();
  });

  let stopRequests = 0;
  await page.route('**/api/auth/admin/stop-impersonating', async (route) => {
    stopRequests += 1;
    await route.fulfill({ status: 500, json: { message: 'Could not switch accounts.' } });
  });

  await page.goto('/outreach', { waitUntil: 'commit' });
  const create = page.getByRole('button', { name: 'Create opportunity' });
  const stop = page.getByRole('button', { name: 'Stop impersonating' });
  try {
    await expect(create).toBeDisabled();
    await expect(stop).toBeDisabled();
  } finally {
    releaseScripts();
  }

  await create.click();
  await expect(
    page.locator('[data-slot="card-title"]').getByText('Create opportunity', { exact: true }),
  ).toHaveCount(1);

  await stop.click();
  await expect(page.getByText('Could not switch accounts.')).toBeVisible();
  await expect(stop).toBeEnabled();
  expect(stopRequests).toBe(1);
});
