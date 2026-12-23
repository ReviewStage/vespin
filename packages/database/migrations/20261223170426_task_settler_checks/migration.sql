ALTER TABLE "task" ADD CONSTRAINT "task_completed_at" CHECK (("status" in ('done', 'canceled')) = ("completed_at" is not null)) NOT VALID;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_done_by" CHECK (("completed_at" is null) = ("done_by" is null)) NOT VALID;
