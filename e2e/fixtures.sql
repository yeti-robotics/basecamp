BEGIN;
INSERT INTO seasons (name, starts_on, ends_on, started_at, ended_at)
VALUES ('Fixture Season', CURRENT_DATE - 180, CURRENT_DATE + 180, CURRENT_DATE - 180, CURRENT_DATE + 180);

INSERT INTO "user" (id, name, preferred_name, email) VALUES
  ('admin', 'Fixture Admin', 'Fixture Admin', 'admin@example.invalid'),
  ('mentor', 'Fixture Mentor', 'Fixture Mentor', 'mentor@example.invalid'),
  ('export', 'Export Student', 'Export Student', 'export@example.invalid'),
  ('edit', 'Correction Student', 'Correction Student', 'edit@example.invalid');
UPDATE "user" SET role = 'local_maintainer' WHERE id = 'mentor';
INSERT INTO account (id, account_id, provider_id, user_id, updated_at)
VALUES ('admin-discord', '100000000000000005', 'discord', 'admin', now()),
       ('mentor-discord', '100000000000000002', 'discord', 'mentor', now());
INSERT INTO season_memberships (season_id, user_id, role, student_experience)
SELECT id, 'mentor', 'mentor', NULL FROM seasons;
INSERT INTO season_memberships (season_id, user_id, role, student_experience)
SELECT id, 'admin', 'team_admin', NULL FROM seasons;
INSERT INTO season_memberships (season_id, user_id, role, student_experience)
SELECT seasons.id, students.id, 'student', 'rookie' FROM seasons
CROSS JOIN (VALUES ('export'), ('edit')) AS students(id);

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
INSERT INTO season_memberships (season_id, user_id, role, student_experience)
SELECT id, 'progress-member', 'student'::season_role, 'rookie'::student_experience FROM seasons
UNION ALL SELECT id, 'progress-leader', 'student_leader', 'rookie' FROM seasons;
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
COMMIT;
