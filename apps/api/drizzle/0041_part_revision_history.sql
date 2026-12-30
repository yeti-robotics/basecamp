CREATE TABLE "part_revisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"part_id" integer NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"revision" text,
	"category" text,
	"upc_code" text,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text
);
--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "part_revisions" ADD CONSTRAINT "part_revisions_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "part_revisions" ADD CONSTRAINT "part_revisions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "part_revisions_part_idx" ON "part_revisions" USING btree ("part_id","changed_at");--> statement-breakpoint
INSERT INTO "part_revisions" ("part_id", "name", "description", "revision", "category", "upc_code")
SELECT "id", "name", "description", "revision", "category", "upc_code" FROM "parts";
