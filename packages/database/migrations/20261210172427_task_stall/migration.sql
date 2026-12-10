CREATE TABLE "task_stall" (
	"task_id" uuid PRIMARY KEY,
	"nudged_at" timestamp with time zone NOT NULL,
	"escalated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "task_stall" ADD CONSTRAINT "task_stall_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;