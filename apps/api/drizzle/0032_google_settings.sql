CREATE TABLE "google_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"email" text NOT NULL,
	"ciphertext" text NOT NULL,
	"spreadsheet_id" text NOT NULL,
	"enabled" boolean NOT NULL,
	"pending" jsonb,
	"last_attempt_day" date,
	"last_coverage_day" date,
	"last_success_at" timestamp with time zone,
	"record_count" integer,
	"error" text,
	CONSTRAINT "google_settings_singleton" CHECK ("google_settings"."id" = 1)
);
