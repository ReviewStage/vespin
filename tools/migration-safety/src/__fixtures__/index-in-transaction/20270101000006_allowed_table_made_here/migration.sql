CREATE TABLE "note" ("id" uuid PRIMARY KEY, "task_id" uuid);
--> statement-breakpoint
CREATE INDEX "note_task" ON "note" ("task_id");
