BEGIN;
INSERT INTO seasons (name, starts_on, ends_on, started_at, ended_at)
VALUES ('Fixture Season', CURRENT_DATE - 180, CURRENT_DATE + 180, CURRENT_DATE - 180, CURRENT_DATE + 180);

INSERT INTO "user" (id, name, preferred_name, email) VALUES
  ('admin', 'Fixture Admin', 'Fixture Admin', 'admin@example.invalid'),
  ('mentor', 'Fixture Mentor', 'Fixture Mentor', 'mentor@example.invalid'),
  ('export', 'Export Student', 'Export Student', 'export@example.invalid'),
  ('edit', 'Correction Student', 'Correction Student', 'edit@example.invalid');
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
COMMIT;
