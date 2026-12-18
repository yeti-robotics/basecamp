BEGIN;
SET LOCAL TIME ZONE 'UTC';
INSERT INTO seasons (starts_on, ends_on, started_at, ended_at)
VALUES (CURRENT_DATE - 180, CURRENT_DATE + 180, CURRENT_DATE - 180, CURRENT_DATE + 180);

INSERT INTO "user" (id, name, preferred_name, email) VALUES
  ('admin', 'Fixture Admin', 'Fixture Admin', 'admin@example.invalid'),
  ('mentor', 'Fixture Mentor', 'Fixture Mentor', 'mentor@example.invalid'),
  ('export', 'Export Student', 'Export Student', 'export@example.invalid'),
  ('edit', 'Correction Student', 'Correction Student', 'edit@example.invalid');
UPDATE "user" SET role = 'local_maintainer' WHERE id = 'mentor';
-- Leave the admin's stored scope null, as on a legacy account after a fresh OAuth sign-in.
INSERT INTO account (id, account_id, provider_id, user_id, updated_at)
VALUES ('admin-discord', '100000000000000005', 'discord', 'admin', now()),
       ('mentor-discord', '100000000000000002', 'discord', 'mentor', now());
-- Multiple linked accounts must not duplicate season memberships or expose credentials.
INSERT INTO account (id, account_id, provider_id, user_id, updated_at) VALUES
  ('export-google-1', 'example-google-1', 'google', 'export', now()),
  ('export-google-2', 'example-google-2', 'google', 'export', now()),
  ('export-github', 'example-github', 'github', 'export', now()),
  ('export-local', 'export', 'credential', 'export', now());
INSERT INTO season_memberships (season_id, user_id, role, student_experience)
SELECT id, 'mentor', 'mentor', NULL FROM seasons;
INSERT INTO season_memberships (season_id, user_id, role, student_experience)
SELECT id, 'admin', 'team_admin', NULL FROM seasons;
INSERT INTO season_memberships (season_id, user_id, role, student_experience)
SELECT seasons.id, students.id, 'student', 'rookie' FROM seasons
CROSS JOIN (VALUES ('export'), ('edit')) AS students(id);

-- Separate users without roster memberships keep these open sessions isolated.
INSERT INTO "user" (id, name, preferred_name, email) VALUES
  ('active-session', 'Sam Active', 'Sam Active', 'active-session@example.invalid'),
  ('stale-session', 'Alex Overdue', 'Alex Overdue', 'stale-session@example.invalid');
INSERT INTO attendance (user_id, checked_in_at, checked_out_at, category) VALUES
  ('active-session', now() - interval '5 minutes', NULL, 'meeting'),
  ('stale-session', now() - interval '2 days', NULL, 'meeting');

-- Bracket the 23-hour March 8, 2026 day in America/Chicago.
INSERT INTO "user" (id, name, preferred_name, email) VALUES
  ('timezone-student', 'Timezone Student', 'Timezone Student', 'timezone@example.invalid');
INSERT INTO attendance (user_id, checked_in_at, checked_out_at, category) VALUES
  ('timezone-student', '2026-03-08T05:59:00Z', '2026-03-08T06:29:00Z', 'meeting'),
  ('timezone-student', '2026-03-08T06:00:00Z', '2026-03-08T06:30:00Z', 'meeting'),
  ('timezone-student', '2026-03-09T04:59:00Z', '2026-03-09T05:29:00Z', 'meeting'),
  ('timezone-student', '2026-03-09T05:00:00Z', '2026-03-09T05:30:00Z', 'meeting');

-- 201 matches make the oldest row exportable but absent from the 200-row table.
INSERT INTO attendance (user_id, checked_in_at, checked_out_at, category)
SELECT 'export', start_at, start_at + interval '1 hour', 'meeting'
FROM generate_series(timestamp '2025-01-15 12:00', timestamp '2025-01-15 15:20', interval '1 minute') AS start_at;
INSERT INTO attendance (user_id, checked_in_at, checked_out_at, category, status) VALUES
  ('export', '2025-01-15 19:00', '2025-01-15 20:00', 'meeting', 'excused'),
  ('edit', '2025-01-15 19:00', '2025-01-15 20:00', 'meeting', 'normal');
INSERT INTO "user" (id, name, preferred_name, email)
VALUES ('credit-student', 'Credit Student', 'Credit Student', 'credit@example.invalid');
INSERT INTO account (id, account_id, provider_id, user_id, updated_at)
VALUES ('credit-discord', '100000000000000006', 'discord', 'credit-student', now());
INSERT INTO season_memberships (season_id, user_id, role, student_experience, joined_at, started_at)
SELECT id, 'credit-student', 'student', 'rookie', now() - interval '7 days', now() - interval '7 days'
FROM seasons;
INSERT INTO events (season_id, name, location, starts_at, ends_at, event_type, hour_category,
                    outreach_capacity, registration_closes_at, supervisor_user_id)
SELECT id, 'Completed outreach demo', 'Library', now() - interval '2 days',
       now() - interval '2 days' + interval '3 hours', 'outreach', 'outreach',
       10, now() - interval '3 days', 'mentor'
FROM seasons;
INSERT INTO outreach_registrations (event_id, user_id, registered_at)
SELECT id, 'credit-student', now() - interval '4 days' FROM events WHERE name = 'Completed outreach demo';
INSERT INTO events (season_id, name, location, starts_at, ends_at, event_type, hour_category,
                    outreach_capacity, registration_closes_at, supervisor_user_id)
SELECT id, 'Outreach credit UI rehearsal', 'School', date_trunc('minute', now()) - interval '5 days',
       date_trunc('minute', now()) - interval '5 days' + interval '2 hours', 'outreach', 'outreach',
       10, now() - interval '6 days', 'mentor'
FROM seasons;
INSERT INTO outreach_registrations (event_id, user_id, registered_at)
SELECT id, 'credit-student', now() - interval '7 days' FROM events WHERE name = 'Outreach credit UI rehearsal';

-- Two past weeks let the mobile roll call exercise real elapsed sessions without changing clocks.
INSERT INTO outreach_programs (name, program_type, partner_name, default_location, lead_user_id, created_by)
VALUES ('Ridgeview Robotics Club', 'school', 'Ridgeview Elementary', 'Robotics lab', 'mentor', 'mentor');

INSERT INTO outreach_program_memberships (program_id, season_id, starts_on, user_id, created_by)
SELECT p.id, s.id, CURRENT_DATE - 14, m.student, 'mentor'
FROM outreach_programs p CROSS JOIN seasons s CROSS JOIN (VALUES ('credit-student'), ('edit')) m(student)
WHERE p.name = 'Ridgeview Robotics Club';

INSERT INTO outreach_schedules (program_id, season_id, starts_on, ends_on, days_of_week,
                               local_start_time, local_end_time, timezone, location, capacity, created_by)
SELECT p.id, s.id, CURRENT_DATE - 10, CURRENT_DATE - 3, ARRAY[extract(dow FROM CURRENT_DATE - 3)::int],
       '15:00', '17:00', 'America/New_York', p.default_location, 2, 'mentor'
FROM outreach_programs p CROSS JOIN seasons s WHERE p.name = 'Ridgeview Robotics Club';

INSERT INTO events (season_id, name, location, starts_at, ends_at, event_type, hour_category,
                    outreach_capacity, registration_closes_at, supervisor_user_id,
                    outreach_program_id, outreach_schedule_id, original_starts_at)
SELECT schedule.season_id, p.name, schedule.location, slot.start_at, slot.start_at + interval '2 hours',
       'outreach', 'outreach', schedule.capacity, slot.start_at, 'mentor', p.id, schedule.id, slot.start_at
FROM outreach_schedules schedule JOIN outreach_programs p ON p.id = schedule.program_id
CROSS JOIN LATERAL (VALUES (schedule.starts_on), (schedule.ends_on)) dates(day)
CROSS JOIN LATERAL (SELECT (dates.day + time '15:00') AT TIME ZONE schedule.timezone) slot(start_at)
WHERE p.name = 'Ridgeview Robotics Club';

INSERT INTO outreach_registrations (event_id, user_id, registered_at, membership_id, registration_source)
SELECT e.id, m.user_id, m.starts_on, m.id, 'roster'
FROM events e JOIN outreach_program_memberships m ON m.program_id = e.outreach_program_id
WHERE e.name = 'Ridgeview Robotics Club';

-- Persist sessions without running the sign-in hook, like accounts already signed in at rollover.
INSERT INTO "user" (id, name, preferred_name, first_name, last_name, email, banned) VALUES
  ('rollover-student', 'Rollover Student', 'Rollover Student', 'Rollover', 'Student', 'rollover@example.invalid', false),
  ('suspended-session', 'Suspended Student', 'Suspended Student', 'Suspended', 'Student', 'suspended@example.invalid', true);
INSERT INTO account (id, account_id, provider_id, user_id, access_token, scope, updated_at)
VALUES ('rollover-discord', '100000000000000007', 'discord', 'rollover-student',
        'rollover-student', 'guilds.members.read', now());
INSERT INTO session (id, user_id, token, expires_at, updated_at) VALUES
  ('rollover-fixture', 'rollover-student', 'rollover-fixture', now() + interval '1 day', now()),
  ('suspended-fixture', 'suspended-session', 'suspended-fixture', now() + interval '1 day', now());
INSERT INTO "user" (id, name, preferred_name, first_name, last_name, email) VALUES
  ('progress-member', 'Progress Member', 'Progress Member', 'Progress', 'Member', 'progress-member@example.invalid'),
  ('progress-leader', 'Progress Leader', 'Progress Leader', 'Progress', 'Leader', 'progress-leader@example.invalid');
INSERT INTO account (id, account_id, provider_id, user_id, updated_at)
VALUES ('progress-leader-discord', '100000000000000017', 'discord', 'progress-leader', now());
INSERT INTO season_memberships (season_id, user_id, role, student_experience, leadership_at_start)
SELECT id, 'progress-member', 'student'::season_role, 'rookie'::student_experience, false FROM seasons
UNION ALL SELECT id, 'progress-leader', 'student_leader', 'rookie', true FROM seasons;
INSERT INTO events (season_id, name, location, starts_at, ends_at, event_type, hour_category)
SELECT seasons.id, sample.name, 'Workshop', CURRENT_DATE - sample.days_ago,
       CURRENT_DATE - sample.days_ago + sample.duration, sample.kind::event_type, 'meeting'
FROM seasons CROSS JOIN (VALUES
  ('Progress build', 10, interval '17 hours', 'meeting'),
  ('Progress excused meeting', 8, interval '3 hours', 'meeting'),
  ('Progress optional build', 6, interval '13 hours', 'extra_meeting')
) AS sample(name, days_ago, duration, kind);
INSERT INTO attendance (user_id, event_id, checked_in_at, checked_out_at, category, status)
SELECT students.id, events.id, starts_at, ends_at, 'meeting',
       CASE WHEN events.name = 'Progress optional build' THEN 'normal' ELSE 'excused' END::attendance_status
FROM events CROSS JOIN (VALUES ('progress-member'), ('progress-leader')) AS students(id)
WHERE events.name IN ('Progress optional build', 'Progress excused meeting');

INSERT INTO "user" (id, name, preferred_name, first_name, last_name, email)
VALUES ('sheet-member', 'discord-handle', 'Alex Smith', 'Alex', 'Smith', 'sheet-member@example.invalid');

-- Add the historical season after the fixtures that assume one active season.
WITH past AS (
  INSERT INTO seasons (starts_on, ends_on, started_at, ended_at)
  VALUES ('2001-01-01', '2001-12-31', '2001-01-01', '2002-01-01')
  RETURNING id
), historical_meeting AS (
  INSERT INTO events (season_id, name, location, starts_at, ends_at, event_type, hour_category)
  SELECT id, 'Google Sheets historical meeting', 'Workshop', '2001-05-15 19:00+00',
         '2001-05-15 20:00+00', 'meeting', 'meeting' FROM past
  RETURNING id, starts_at, ends_at
)
INSERT INTO attendance (user_id, event_id, checked_in_at, checked_out_at, category)
SELECT 'sheet-member', id, starts_at, ends_at, 'meeting' FROM historical_meeting;
INSERT INTO attendance (user_id, checked_in_at, checked_out_at, category, status, credited_seconds)
VALUES ('sheet-member', '2001-06-01 15:00+00', '2001-06-01 15:00+00', 'outreach', 'manual', 3600),
       ('sheet-member', '2001-06-02 15:00+00', '2001-06-02 16:00+00', 'outreach', 'manual', NULL);

-- Keep machine-import credits isolated from the credit-student UI scenarios.
INSERT INTO "user" (id,name,email) VALUES ('import-student','Import Student','import@example.invalid');
INSERT INTO account (id, account_id, provider_id, user_id, updated_at)
VALUES ('import-discord','100000000000000987','discord','import-student',now());
INSERT INTO season_memberships (season_id,user_id,role,student_experience)
SELECT id,'import-student','student','rookie' FROM seasons;
COMMIT;
