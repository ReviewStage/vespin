-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "claude_session_entries_uuid";
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "claude_session_entries_uuid" ON "claude_session_entries" ("conversation_id","project_key","session_id","subpath","entry_uuid") NULLS NOT DISTINCT WHERE "entry_uuid" is not null;
