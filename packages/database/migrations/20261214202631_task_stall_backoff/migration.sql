ALTER TABLE "task_stall" ADD COLUMN "nudge_line_id" text;--> statement-breakpoint
ALTER TABLE "task_stall" ADD COLUMN "nudges" integer DEFAULT 1 NOT NULL;