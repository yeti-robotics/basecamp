CREATE TABLE "outreach_registrations" (
	"event_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"registered_at" timestamp DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp,
	CONSTRAINT "outreach_registrations_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "outreach_capacity" integer;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "registration_closes_at" timestamp;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "supervisor_user_id" text;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD CONSTRAINT "outreach_registrations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD CONSTRAINT "outreach_registrations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outreach_registrations_user_id_idx" ON "outreach_registrations" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_supervisor_user_id_user_id_fk" FOREIGN KEY ("supervisor_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_outreach_settings" CHECK (
    ("events"."outreach_capacity" IS NULL AND "events"."registration_closes_at" IS NULL AND "events"."supervisor_user_id" IS NULL)
    OR ("events"."outreach_capacity" IS NOT NULL AND "events"."outreach_capacity" > 0
      AND "events"."registration_closes_at" IS NOT NULL AND "events"."registration_closes_at" <= "events"."starts_at"
      AND "events"."supervisor_user_id" IS NOT NULL AND "events"."event_type" = 'outreach'
      AND "events"."hour_category" = 'outreach')
  );