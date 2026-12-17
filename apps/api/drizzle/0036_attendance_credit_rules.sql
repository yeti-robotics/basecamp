CREATE TABLE "attendance_credit_rules" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"stale_minutes" integer NOT NULL,
	"credit_minutes" integer NOT NULL,
	"meeting_percent" integer,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_credit_percent" CHECK ("attendance_credit_rules"."meeting_percent" between 1 and 100),
	CONSTRAINT "attendance_credit_singleton" CHECK ("attendance_credit_rules"."id" = 1),
	CONSTRAINT "attendance_credit_range" CHECK ("attendance_credit_rules"."stale_minutes" between 1 and 1440 and "attendance_credit_rules"."credit_minutes" between 1 and "attendance_credit_rules"."stale_minutes")
);
--> statement-breakpoint
ALTER TABLE "attendance" ADD COLUMN "automatic_credit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_credit_rules" ADD CONSTRAINT "attendance_credit_rules_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;