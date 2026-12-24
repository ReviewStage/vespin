CREATE TABLE "job" ("a" text);
--> statement-breakpoint
ALTER TABLE "job" RENAME "a" TO "b";
--> statement-breakpoint
ALTER TABLE "job" RENAME TO "work";
--> statement-breakpoint
ALTER TABLE "task" RENAME CONSTRAINT "task_a" TO "task_b";
