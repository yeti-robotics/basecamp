CREATE TABLE "eligibility_overrides" (
	"id" serial PRIMARY KEY NOT NULL,
	"set_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"eligible" boolean,
	"reason" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "eligibility_overrides_reason" CHECK (length(trim("eligibility_overrides"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "requirement_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"set_id" integer NOT NULL,
	"metric" text NOT NULL,
	"audience" text NOT NULL,
	"operator" text NOT NULL,
	"threshold" numeric(12, 2) NOT NULL,
	"enabled" boolean NOT NULL,
	CONSTRAINT "requirement_rules_per_audience" UNIQUE("set_id","metric","audience"),
	CONSTRAINT "requirement_rules_operator" CHECK ("requirement_rules"."operator" = 'gte'),
	CONSTRAINT "requirement_rules_metric_audience" CHECK (
      ("requirement_rules"."metric" = 'outreach' and "requirement_rules"."audience" in ('rookie', 'veteran')) or
      ("requirement_rules"."metric" = 'attendance' and "requirement_rules"."audience" in ('member', 'leadership'))),
	CONSTRAINT "requirement_rules_threshold" CHECK (
      "requirement_rules"."threshold" >= 0 and "requirement_rules"."threshold" <> 'NaN'
      and ("requirement_rules"."metric" <> 'attendance' or "requirement_rules"."threshold" <= 100))
);
--> statement-breakpoint
CREATE TABLE "requirement_sets" (
	"id" serial PRIMARY KEY NOT NULL,
	"season_id" integer NOT NULL,
	"name" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "season_memberships" ADD COLUMN "leadership_at_start" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "eligibility_overrides" ADD CONSTRAINT "eligibility_overrides_set_id_requirement_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."requirement_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility_overrides" ADD CONSTRAINT "eligibility_overrides_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eligibility_overrides" ADD CONSTRAINT "eligibility_overrides_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_rules" ADD CONSTRAINT "requirement_rules_set_id_requirement_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."requirement_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_sets" ADD CONSTRAINT "requirement_sets_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "eligibility_overrides_latest" ON "eligibility_overrides" USING btree ("set_id","user_id","id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "requirement_sets_default_per_season" ON "requirement_sets" USING btree ("season_id") WHERE "requirement_sets"."is_default";
--> statement-breakpoint
-- The earliest recorded assignment predates any midseason promotion. For
-- imported memberships without assignment history, retain the recorded role.
WITH initial_roles AS (
  SELECT DISTINCT ON (season_id, subject_user_id)
    season_id, subject_user_id, COALESCE("before"->>'role', "after"->>'role') AS role
  FROM roster_audit
  WHERE COALESCE("before"->>'role', "after"->>'role') IS NOT NULL
  ORDER BY season_id, subject_user_id, created_at, id
)
UPDATE season_memberships AS m
SET leadership_at_start = COALESCE((
  SELECT r.role FROM initial_roles r
  WHERE r.season_id = m.season_id AND r.subject_user_id = m.user_id
), m.role::text) = 'student_leader';
--> statement-breakpoint
INSERT INTO requirement_sets (season_id, name, is_default)
SELECT id, 'Season requirements', true FROM seasons;
--> statement-breakpoint
-- The previous outreach calculation used the non-leader hours for both roles.
-- Meeting targets were percentages, independent of legacy absolute hours.
INSERT INTO requirement_rules (set_id, metric, audience, operator, threshold, enabled)
SELECT s.id, r.metric, r.audience, 'gte', COALESCE(h.required_hours, r.threshold), true
FROM requirement_sets s
CROSS JOIN (VALUES
  ('outreach', 'rookie', 50),
  ('outreach', 'veteran', 100),
  ('attendance', 'member', 75),
  ('attendance', 'leadership', 85)
) r(metric, audience, threshold)
LEFT JOIN hour_requirements h ON h.season_id = s.season_id AND h.category = 'outreach'
  AND NOT h.is_leader AND h.status::text = r.audience;
