import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { config } from 'dotenv';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

const { values } = parseArgs({ options: { 'admin-discord-id': { type: 'string' } } });
const adminDiscordId = values['admin-discord-id'];
if (adminDiscordId !== undefined && !/^\d{17,20}$/.test(adminDiscordId)) {
  throw new Error('--admin-discord-id must be a Discord user ID');
}

config({
  path: ['../.env.local', '../.env'].map((path) => fileURLToPath(new URL(path, import.meta.url))),
  quiet: true,
});

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const target = new URL(databaseUrl);
if (
  process.env.NODE_ENV === 'production' ||
  !['postgres:', 'postgresql:'].includes(target.protocol) ||
  !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
  target.searchParams.has('host') ||
  target.searchParams.has('hostaddr')
) {
  throw new Error('db:seed only accepts a local, non-production PostgreSQL database');
}

const names = [
  'Alex Morgan',
  'Morgan Chen',
  'Jordan Patel',
  'Taylor Rivera',
  'Casey Johnson',
  'Sam Williams',
  'Jamie Kim',
  'Riley Garcia',
  'Avery Thompson',
  'Quinn Davis',
  'Cameron Lee',
  'Drew Wilson',
  'Parker Nguyen',
  'Reese Martinez',
  'Rowan Clark',
  'Skyler Lewis',
  'Charlie Walker',
  'Emerson Hall',
  'Finley Allen',
  'Harper Young',
  'Logan Scott',
  'Sage Robinson',
  'Dakota King',
  'Phoenix Wright',
];

const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 5000 });
const db = drizzle(pool);

async function grantLocalAdmin(tx, seasonId, discordId) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('basecamp-roster-admins'))`);
  const { rows: accounts } = await tx.execute(sql`
    SELECT u.id, u.banned
    FROM account a JOIN "user" u ON u.id = a.user_id
    WHERE a.provider_id = 'discord' AND a.account_id = ${discordId}
  `);
  const account = accounts[0];
  if (!account)
    throw new Error('Sign in with that Discord account before seeding Team Admin access');
  if (account.banned) throw new Error('The linked local account is suspended');

  const { rows: memberships } = await tx.execute(sql`
    SELECT role, student_experience AS "studentExperience", state FROM season_memberships
    WHERE season_id = ${seasonId} AND user_id = ${account.id}
    FOR UPDATE
  `);
  const before = memberships[0] ?? null;
  if (before?.state === 'removed')
    throw new Error('The linked local account was removed this season');
  if (before?.role === 'team_admin') return;

  await tx.execute(sql`
    INSERT INTO season_memberships (season_id, user_id, role, student_experience)
    VALUES (${seasonId}, ${account.id}, 'team_admin', NULL)
    ON CONFLICT (season_id, user_id) DO UPDATE SET role = 'team_admin', student_experience = NULL
  `);
  const after = { role: 'team_admin', studentExperience: null, state: 'active' };
  await tx.execute(sql`
    INSERT INTO roster_audit (subject_user_id, season_id, action, before, after, reason)
    VALUES (${account.id}, ${seasonId}, 'admin_seeded',
      ${before && JSON.stringify(before)}::jsonb, ${JSON.stringify(after)}::jsonb, 'Local database seed')
  `);
}

try {
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('basecamp-season-dates'))`);
    const { rows: settings } = await tx.execute(sql`SELECT time_zone FROM team_settings LIMIT 1`);
    const timeZone = settings[0]?.time_zone ?? 'America/New_York';
    const { rows: dates } = await tx.execute(sql`
      SELECT (CURRENT_TIMESTAMP AT TIME ZONE ${timeZone})::date::text AS today
    `);
    const today = dates[0].today;
    const { rows: currentSeasons } = await tx.execute(sql`
      SELECT id, name FROM seasons
      WHERE starts_on <= ${today}::date AND ends_on >= ${today}::date
      ORDER BY starts_on
    `);
    if (currentSeasons.length > 1)
      throw new Error('Multiple current seasons exist; fix their dates first');
    let season = currentSeasons[0];
    if (!season) {
      let year = Number(today.slice(0, 4));
      if (today < `${year}-05-15`) year -= 1;
      const startsOn = `${year}-05-15`;
      const endsOn = `${year + 1}-05-14`;
      const { rows: overlaps } = await tx.execute(sql`
        SELECT id FROM seasons WHERE starts_on <= ${endsOn}::date AND ends_on >= ${startsOn}::date
      `);
      if (overlaps.length) {
        throw new Error(
          'The default seed season overlaps an existing season; configure a current season first',
        );
      }
      const { rows } = await tx.execute(sql`
        INSERT INTO seasons (starts_on, ends_on, started_at, ended_at)
        VALUES (
          ${startsOn}::date, ${endsOn}::date,
          (${startsOn}::date::timestamp AT TIME ZONE ${timeZone}),
          ((${endsOn}::date + 1)::timestamp AT TIME ZONE ${timeZone})
        ) RETURNING id, name
      `);
      season = rows[0];
    }

    if (adminDiscordId) await grantLocalAdmin(tx, season.id, adminDiscordId);

    let usersAdded = 0;
    let membershipsAdded = 0;
    for (const [index, name] of names.entries()) {
      const userId = `local-roster-seed-${String(index + 1).padStart(2, '0')}`;
      const [firstName, lastName] = name.split(' ');
      const banned = index === 21;
      const removed = index >= 22;
      const role = index < 4 ? 'mentor' : index < 8 ? 'student_leader' : 'student';
      const experience = role === 'mentor' ? null : index % 2 === 0 ? 'rookie' : 'veteran';
      const userResult = await tx.execute(sql`
        INSERT INTO "user" (id, name, preferred_name, first_name, last_name, email, banned, ban_reason)
        VALUES (${userId}, ${name}, ${name}, ${firstName}, ${lastName},
          ${`${userId}@example.invalid`}, ${banned},
          ${banned ? 'Local demo suspension' : null})
        ON CONFLICT (id) DO NOTHING
      `);
      usersAdded += userResult.rowCount;
      const membershipResult = await tx.execute(sql`
        INSERT INTO season_memberships
          (season_id, user_id, role, student_experience, leadership_at_start, state, removed_at, ended_at)
        VALUES (${season.id}, ${userId}, ${role}, ${experience}, ${role === 'student_leader'},
          ${removed ? 'removed' : 'active'},
          ${removed ? new Date().toISOString() : null}::timestamptz,
          ${removed ? new Date().toISOString() : null}::timestamptz)
        ON CONFLICT (season_id, user_id) DO NOTHING
      `);
      membershipsAdded += membershipResult.rowCount;
    }
    return { season, usersAdded, membershipsAdded };
  });
  console.log(`Seeded local database ${target.pathname.slice(1)} at ${target.hostname}.`);
  console.log(`Season: ${result.season.name} (ID ${result.season.id}).`);
  console.log(
    `Added ${result.usersAdded} fake users and ${result.membershipsAdded} roster memberships.`,
  );
  if (adminDiscordId)
    console.log('The linked Discord account has Team Admin access for this season.');
  console.log('Open /roster as a Mentor or Team Admin to see the demo roster.');
} finally {
  await pool.end();
}
