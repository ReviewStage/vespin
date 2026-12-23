-- vespin:online task
ALTER TABLE "task" VALIDATE CONSTRAINT "task_size";
--> statement-breakpoint
REINDEX INDEX CONCURRENTLY "task_owner";
