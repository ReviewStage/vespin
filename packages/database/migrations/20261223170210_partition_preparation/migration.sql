-- vespin:online sync_log usage_charge write_receipt
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "sync_log_partition_key" ON "sync_log" ("id", "at");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "usage_charge_partition_key" ON "usage_charge" ("id", "occurred_at");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "usage_charge_partition_source" ON "usage_charge" ("kind", "source_id", "occurred_at");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "write_receipt_partition_key" ON "write_receipt" ("user_id", "key", "written_at");
