ALTER TABLE "inventory_movements" ADD COLUMN "kind" text DEFAULT 'adjustment' NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN "order_id" integer;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_movements_part_idx" ON "inventory_movements" USING btree ("part_id","occured_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_movements_order_uidx" ON "inventory_movements" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "orders_part_idx" ON "orders" USING btree ("part_id");--> statement-breakpoint
CREATE INDEX "orders_requester_idx" ON "orders" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "parts_normalized_upc_idx" ON "parts" USING btree (lower(trim("upc_code")));