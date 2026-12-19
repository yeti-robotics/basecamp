CREATE TABLE "outreach_swaps" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_id" integer NOT NULL,
	"outgoing_user_id" text NOT NULL,
	"incoming_user_id" text NOT NULL,
	"requested_at" timestamp NOT NULL,
	"resolved_at" timestamp,
	"status" text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "outreach_swap_distinct_users" CHECK ("outreach_swaps"."outgoing_user_id" <> "outreach_swaps"."incoming_user_id"),
	CONSTRAINT "outreach_swap_resolution" CHECK (("outreach_swaps"."status" = 'pending' AND "outreach_swaps"."resolved_at" IS NULL)
        OR ("outreach_swaps"."status" IN ('accepted', 'declined', 'cancelled', 'expired') AND "outreach_swaps"."resolved_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "outreach_swaps" ADD CONSTRAINT "outreach_swaps_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_swaps" ADD CONSTRAINT "outreach_swaps_outgoing_user_id_user_id_fk" FOREIGN KEY ("outgoing_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_swaps" ADD CONSTRAINT "outreach_swaps_incoming_user_id_user_id_fk" FOREIGN KEY ("incoming_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_swap_pending_outgoing_idx" ON "outreach_swaps" USING btree ("outgoing_user_id","event_id") WHERE "outreach_swaps"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "outreach_swap_outgoing_idx" ON "outreach_swaps" USING btree ("outgoing_user_id");--> statement-breakpoint
CREATE INDEX "outreach_swap_incoming_idx" ON "outreach_swaps" USING btree ("incoming_user_id","event_id");