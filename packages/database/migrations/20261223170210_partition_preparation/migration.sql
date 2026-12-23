-- vespin:online sync_log usage_charge write_receipt
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "sync_log_partition_key" ON "sync_log" ("id", "at");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "usage_charge_partition_key" ON "usage_charge" ("id", "occurred_at");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "usage_charge_partition_source" ON "usage_charge" ("kind", "source_id", "occurred_at");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "write_receipt_partition_key" ON "write_receipt" ("user_id", "key", "written_at");
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "sync_log" DROP CONSTRAINT IF EXISTS "sync_log_partition_bound";
	EXECUTE format('ALTER TABLE "sync_log" ADD CONSTRAINT "sync_log_partition_bound" CHECK ("at" < %L) NOT VALID', date_trunc('day', now(), 'UTC') + interval '2 days');
END $$;
--> statement-breakpoint
ALTER TABLE "sync_log" VALIDATE CONSTRAINT "sync_log_partition_bound";
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "usage_charge" DROP CONSTRAINT IF EXISTS "usage_charge_partition_bound";
	EXECUTE format('ALTER TABLE "usage_charge" ADD CONSTRAINT "usage_charge_partition_bound" CHECK ("occurred_at" < %L) NOT VALID', (date_trunc('month', (now() + interval '7 days') AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC');
END $$;
--> statement-breakpoint
ALTER TABLE "usage_charge" VALIDATE CONSTRAINT "usage_charge_partition_bound";
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "write_receipt" DROP CONSTRAINT IF EXISTS "write_receipt_partition_bound";
	EXECUTE format('ALTER TABLE "write_receipt" ADD CONSTRAINT "write_receipt_partition_bound" CHECK ("written_at" < %L) NOT VALID', date_trunc('day', now(), 'UTC') + interval '2 days');
END $$;
--> statement-breakpoint
ALTER TABLE "write_receipt" VALIDATE CONSTRAINT "write_receipt_partition_bound";
