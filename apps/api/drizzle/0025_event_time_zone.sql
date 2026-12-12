ALTER TABLE "outreach_schedules" ALTER COLUMN "timezone" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "time_zone" text;