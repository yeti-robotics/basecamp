ALTER TABLE "events" DROP CONSTRAINT "events_outreach_settings";--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_outreach_settings" CHECK (
    ("events"."outreach_capacity" IS NULL AND "events"."registration_closes_at" IS NULL AND "events"."supervisor_user_id" IS NULL)
    OR ("events"."outreach_capacity" IS NOT NULL AND "events"."outreach_capacity" > 0
      AND "events"."registration_closes_at" IS NOT NULL AND "events"."registration_closes_at" <= "events"."starts_at"
      AND "events"."event_type" = 'outreach'
      AND "events"."hour_category" = 'outreach')
  );