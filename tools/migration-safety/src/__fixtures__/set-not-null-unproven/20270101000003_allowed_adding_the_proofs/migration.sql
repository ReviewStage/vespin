ALTER TABLE "task" ADD CONSTRAINT "task_owner_set" CHECK ("owner_id" IS NOT NULL) NOT VALID;
--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_slug_set" NOT NULL "slug" NOT VALID;
