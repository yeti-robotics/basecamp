ALTER TABLE "attendance" ADD COLUMN "credited_seconds" integer;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_duration_credit" CHECK ("attendance"."credited_seconds" is null or
      ("attendance"."credited_seconds" > 0 and "attendance"."category" = 'outreach' and "attendance"."status" = 'manual'
       and "attendance"."checked_out_at" is not null and "attendance"."checked_in_at" = "attendance"."checked_out_at"));