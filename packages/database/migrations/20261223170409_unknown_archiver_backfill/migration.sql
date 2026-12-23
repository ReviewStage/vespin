UPDATE "agent" SET "archived_by" = jsonb_build_object('by', 'unknown', 'userId', "user_id")
WHERE "archived_at" IS NOT NULL AND "archived_by" IS NULL;--> statement-breakpoint
UPDATE "task" SET "done_by" = jsonb_build_object('by', 'unknown', 'userId', coalesce("user_id", ''))
WHERE "completed_at" IS NOT NULL AND "done_by" IS NULL;
