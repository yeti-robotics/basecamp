ALTER TABLE "attendance" ADD CONSTRAINT "attendance_id_event_user_unique" UNIQUE("id","event_id","user_id");--> statement-breakpoint
ALTER TABLE "outreach_registrations" ADD CONSTRAINT "outreach_registrations_attendance_event_user_fk" FOREIGN KEY ("attendance_id","event_id","user_id") REFERENCES "public"."attendance"("id","event_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_registrations" DROP CONSTRAINT "outreach_registrations_attendance_id_attendance_id_fk";
