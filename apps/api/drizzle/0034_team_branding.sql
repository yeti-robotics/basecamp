CREATE TABLE "team_branding" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"name" text NOT NULL,
	"primary_color" text NOT NULL,
	"secondary_color" text NOT NULL,
	"revision" text NOT NULL,
	"logo" text,
	"favicon" text,
	CONSTRAINT "team_branding_singleton" CHECK ("team_branding"."id" = 1)
);
