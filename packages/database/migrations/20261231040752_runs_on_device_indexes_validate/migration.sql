-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "automation_runs_on_device";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "automation_runs_on_device" ON "automation" ("runs_on_device_id") WHERE "runs_on_device_id" is not null;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "account_preference_runs_on_device";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "account_preference_runs_on_device" ON "account_preference" ("runs_on_device_id") WHERE "runs_on_device_id" is not null;
--> statement-breakpoint
ALTER TABLE "automation" VALIDATE CONSTRAINT "automation_runs_on_device_id_device_id_fkey";
--> statement-breakpoint
ALTER TABLE "account_preference" VALIDATE CONSTRAINT "account_preference_runs_on_device_id_device_id_fkey";
