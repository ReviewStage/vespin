DROP TRIGGER IF EXISTS "created_at_mirror" ON "description_revision";--> statement-breakpoint
DROP TRIGGER IF EXISTS "created_at_mirror" ON "task_page_version";--> statement-breakpoint
DROP FUNCTION IF EXISTS "created_at_mirror"();--> statement-breakpoint
ALTER TABLE "description_revision" DROP COLUMN IF EXISTS "at";--> statement-breakpoint
ALTER TABLE "task_page_version" DROP COLUMN IF EXISTS "at";
