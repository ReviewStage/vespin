-- vespin:online claude_session_entries runner_line
-- A partitioned table's unique keys must hold its partition key, so each table first gets the keys it will have as the
-- first partition of the table the next folder makes.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "claude_session_entry_initial_pkey" ON "claude_session_entries" ("id","created_at");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "claude_session_entry_initial_blobs_idx" ON "claude_session_entries" ("id") WHERE "blob_keys" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "runner_line_initial_pkey" ON "runner_line" ("id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "runner_line_initial_agent_line" ON "runner_line" ("agent_id","line_id","created_at") WHERE "line_id" is not null;
