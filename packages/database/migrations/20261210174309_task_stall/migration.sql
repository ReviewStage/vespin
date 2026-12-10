CREATE TABLE "task_stall" (
	"task_id" uuid PRIMARY KEY,
	"nudged_at" timestamp with time zone NOT NULL,
	"nudged_agent_id" uuid,
	"escalated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "task_stall" ADD CONSTRAINT "task_stall_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_stall" ADD CONSTRAINT "task_stall_nudged_agent_id_agent_id_fkey" FOREIGN KEY ("nudged_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;