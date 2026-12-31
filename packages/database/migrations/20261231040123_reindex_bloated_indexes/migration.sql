-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "agent_sandbox_used_ccnew";
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_sandbox_used_ccold";
--> statement-breakpoint
REINDEX INDEX CONCURRENTLY "agent_sandbox_used";
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "device_agent_line_user_created_ccnew";
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "device_agent_line_user_created_ccold";
--> statement-breakpoint
REINDEX INDEX CONCURRENTLY "device_agent_line_user_created";
