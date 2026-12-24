-- vespin:online task
ALTER TABLE "task" VALIDATE CONSTRAINT "task_owner_set";
--> statement-breakpoint
ALTER TABLE "task" VALIDATE CONSTRAINT "task_slug_set";
