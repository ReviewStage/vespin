-- vespin:online task
SET statement_timeout = '30s';
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "task_owner";
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "task_owner" ON "task" ("owner_id");
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_size";
