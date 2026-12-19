-- Older local checkouts may already have this table from the attendance preview.
CREATE TABLE IF NOT EXISTS "absence_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"event_id" integer NOT NULL,
	"reason" text NOT NULL,
	"requested_at" timestamp DEFAULT now() NOT NULL,
	"decision" text,
	"reviewed_by" text,
	"reviewed_at" timestamp,
	CONSTRAINT "absence_requests_user_event_unique" UNIQUE("user_id","event_id"),
	CONSTRAINT "absence_requests_review_check" CHECK (("absence_requests"."decision" is null and "absence_requests"."reviewed_by" is null and "absence_requests"."reviewed_at" is null)
        or ("absence_requests"."decision" is not null and "absence_requests"."decision" in ('approved', 'declined')
          and "absence_requests"."reviewed_by" is not null and "absence_requests"."reviewed_at" is not null)),
	CONSTRAINT "absence_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id"),
	CONSTRAINT "absence_requests_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id"),
	CONSTRAINT "absence_requests_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id")
);
