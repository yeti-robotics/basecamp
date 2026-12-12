CREATE TABLE "outreach_attendance_audit" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"reason" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outreach_program_memberships" (
	"id" serial PRIMARY KEY NOT NULL,
	"program_id" integer NOT NULL,
	"season_id" integer NOT NULL,
	"starts_on" date NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'regular' NOT NULL,
	"ends_on" date,
	"ended_at" timestamp,
	CONSTRAINT "outreach_member_identity" UNIQUE("id","user_id")
);
--> statement-breakpoint
CREATE TABLE "outreach_programs" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"program_type" text NOT NULL,
	"people_reached" integer,
	"partner_name" text NOT NULL,
	"first_program" text,
	"team_number" text,
	"default_location" text NOT NULL,
	"lead_user_id" text,
	"status" text DEFAULT 'active' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "program_reach_nonnegative" CHECK ("outreach_programs"."people_reached" >= 0)
);
--> statement-breakpoint
CREATE TABLE "outreach_schedules" (
	"id" serial PRIMARY KEY NOT NULL,
	"program_id" integer NOT NULL,
	"season_id" integer NOT NULL,
	"starts_on" date NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"created_by" text NOT NULL,
	"ends_on" date NOT NULL,
	"interval_weeks" integer DEFAULT 1 NOT NULL,
	"days_of_week" integer[] NOT NULL,
	"local_start_time" text NOT NULL,
	"local_end_time" text NOT NULL,
	"timezone" text DEFAULT 'America/New_York' NOT NULL,
	"location" text NOT NULL,
	"capacity" integer NOT NULL,
	"registration_lead_minutes" integer DEFAULT 0 NOT NULL,
	"supervisor_user_id" text,
	"exceptions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "outreach_schedule_scope" UNIQUE("id","program_id","season_id"),
	CONSTRAINT "outreach_schedule_limits" CHECK ("outreach_schedules"."starts_on" <= "outreach_schedules"."ends_on" AND "outreach_schedules"."interval_weeks" > 0 AND "outreach_schedules"."capacity" > 0 AND "outreach_schedules"."registration_lead_minutes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "outreach_program_id" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "outreach_schedule_id" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "original_starts_at" timestamp;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "is_schedule_override" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "impact_notes" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "held_at" timestamp;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD COLUMN "membership_id" integer;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD COLUMN "registration_source" text DEFAULT 'individual' NOT NULL;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD COLUMN "attendance_outcome" text;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD COLUMN "marked_by" text;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD COLUMN "marked_at" timestamp;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD COLUMN "attendance_note" text;--> statement-breakpoint
ALTER TABLE "outreach_attendance_audit" ADD CONSTRAINT "outreach_attendance_audit_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_attendance_audit" ADD CONSTRAINT "outreach_attendance_audit_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_attendance_audit" ADD CONSTRAINT "outreach_attendance_audit_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_program_memberships" ADD CONSTRAINT "outreach_program_memberships_program_id_outreach_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."outreach_programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_program_memberships" ADD CONSTRAINT "outreach_program_memberships_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_program_memberships" ADD CONSTRAINT "outreach_program_memberships_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_program_memberships" ADD CONSTRAINT "outreach_program_memberships_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_programs" ADD CONSTRAINT "outreach_programs_lead_user_id_user_id_fk" FOREIGN KEY ("lead_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_programs" ADD CONSTRAINT "outreach_programs_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_schedules" ADD CONSTRAINT "outreach_schedules_program_id_outreach_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."outreach_programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_schedules" ADD CONSTRAINT "outreach_schedules_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_schedules" ADD CONSTRAINT "outreach_schedules_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_schedules" ADD CONSTRAINT "outreach_schedules_supervisor_user_id_user_id_fk" FOREIGN KEY ("supervisor_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_outreach_program_id_outreach_programs_id_fk" FOREIGN KEY ("outreach_program_id") REFERENCES "public"."outreach_programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "event_outreach_schedule_scope_fk" FOREIGN KEY ("outreach_schedule_id","outreach_program_id","season_id") REFERENCES "public"."outreach_schedules"("id","program_id","season_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD CONSTRAINT "outreach_registrations_marked_by_user_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD CONSTRAINT "registration_member_identity_fk" FOREIGN KEY ("membership_id","user_id") REFERENCES "public"."outreach_program_memberships"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "outreach_occurrence" UNIQUE("outreach_schedule_id","original_starts_at");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "outreach_event_scope" CHECK (("events"."outreach_program_id" IS NULL OR "events"."outreach_capacity" IS NOT NULL) AND
      ("events"."outreach_schedule_id" IS NULL OR ("events"."outreach_program_id" IS NOT NULL AND "events"."original_starts_at" IS NOT NULL)));--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD CONSTRAINT "outreach_outcome" CHECK ("outreach_registrations"."attendance_outcome" IN ('present','absent','excused'));--> statement-breakpoint
UPDATE "outreach_registrations" SET "attendance_outcome" = 'present' WHERE "attendance_id" IS NOT NULL;
