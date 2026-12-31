-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "task_stall_nudged_agent";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "task_stall_nudged_agent" ON "task_stall" ("nudged_agent_id");
