ALTER TABLE "events" ADD COLUMN "people_reached" integer;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "standalone_outreach_reach" CHECK ("events"."people_reached" IS NULL OR
      ("events"."people_reached" >= 0 AND "events"."outreach_capacity" IS NOT NULL AND "events"."outreach_program_id" IS NULL));