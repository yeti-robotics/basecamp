CREATE TABLE "discord_oauth_recovery_audit" (
	"id" serial PRIMARY KEY NOT NULL,
	"action" text NOT NULL,
	"client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discord_oauth_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"active_ciphertext" text NOT NULL,
	"pending_ciphertext" text,
	CONSTRAINT "discord_oauth_singleton_check" CHECK ("discord_oauth_settings"."id" = 1)
);
