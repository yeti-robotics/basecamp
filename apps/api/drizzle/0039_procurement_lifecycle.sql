ALTER TABLE "parts" ADD COLUMN "part_number" text;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "revision" text;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "source" text DEFAULT 'purchased' NOT NULL;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "manufacturing_status" text;--> statement-breakpoint
CREATE UNIQUE INDEX "parts_part_number_uidx" ON "parts" USING btree (lower(trim("part_number")));--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_source_check" CHECK ("parts"."source" in ('purchased', 'manufactured'));--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_manufacturing_status_check" CHECK (("parts"."source" = 'purchased' and "parts"."manufacturing_status" is null) or ("parts"."source" = 'manufactured' and "parts"."manufacturing_status" is not null and "parts"."manufacturing_status" in ('designing', 'ready', 'in_progress', 'complete')));