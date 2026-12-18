ALTER TABLE "events" ADD COLUMN "people_reached" integer;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "outreach_event_engagements" CHECK ("events"."people_reached" IS NULL OR
      ("events"."people_reached" >= 0 AND "events"."outreach_capacity" IS NOT NULL));