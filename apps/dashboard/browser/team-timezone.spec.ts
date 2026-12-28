import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'Asia/Tokyo' });

test('calendar, event list and outreach use the configured team date', async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: 'better-auth.session_token', value: 'stream', domain: '127.0.0.1', path: '/' },
    { name: 'stream-run', value: 'team-zone', domain: '127.0.0.1', path: '/' },
    { name: 'zone-test', value: 'true', domain: '127.0.0.1', path: '/' },
  ]);
  await page.goto('/events?date=2030-12-05');
  const calendar = page.getByRole('region', { name: 'Team calendar' });
  await expect(calendar).toContainText('Timezone outreach');
  await expect(calendar).toContainText('Dec 5, 2030, 10:30 PM');
  await page.getByRole('button', { name: 'December 2030 day 6' }).click();
  await expect(calendar).toContainText('No events scheduled for this date.');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByText('Timezone outreach').last()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Upcoming events' })).toContainText(
    'Dec 5, 2030 · 10:30 PM',
  );
  await page.goto('/outreach');
  const opportunity = page.getByRole('article', { name: 'Timezone outreach' });
  await expect(opportunity).toContainText('December 5, 2030');
  await expect(opportunity).toContainText('10:30 PM');
});
