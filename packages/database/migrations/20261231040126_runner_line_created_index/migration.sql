-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "runner_line_created";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "runner_line_created" ON "runner_line" ("created_at");
