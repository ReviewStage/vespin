CREATE TABLE "task_next" ("id" uuid);
--> statement-breakpoint
ALTER TABLE "task_next" RENAME TO "task";
--> statement-breakpoint
CREATE INDEX "task_id" ON "task" ("id");
