-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "runner_line_user_id";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "runner_line_user_id" ON "runner_line" ("user_id");
