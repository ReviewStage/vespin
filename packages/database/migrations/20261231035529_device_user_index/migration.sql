-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "device_user";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "device_user" ON "device" ("user_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "device_user_seen";
