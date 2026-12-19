CREATE TABLE "admission_approvals" (
	"policy" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "admission_approvals_user_id_policy_pk" PRIMARY KEY("user_id","policy"),
	CONSTRAINT "admission_approvals_policy_check" CHECK ("admission_approvals"."policy" IN ('guild', 'invite'))
);
--> statement-breakpoint
CREATE TABLE "admission_invitations" (
	"discord_id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "admission_invitations_discord_id_check" CHECK ("admission_invitations"."discord_id" ~ '^[0-9]{17,20}$')
);
--> statement-breakpoint
CREATE TABLE "admission_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"policy" text DEFAULT 'guild' NOT NULL,
	CONSTRAINT "admission_settings_singleton_check" CHECK ("admission_settings"."id" = 1),
	CONSTRAINT "admission_settings_policy_check" CHECK ("admission_settings"."policy" IN ('guild', 'invite'))
);
--> statement-breakpoint
ALTER TABLE "admission_approvals" ADD CONSTRAINT "admission_approvals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
INSERT INTO "admission_settings" ("id", "policy") VALUES (1, 'guild');
--> statement-breakpoint
-- Existing installations admitted their Discord users under the guild policy.
INSERT INTO "admission_approvals" ("user_id", "policy")
SELECT DISTINCT "user_id", 'guild' FROM "account" WHERE "provider_id" = 'discord';
