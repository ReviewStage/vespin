ALTER TABLE "task" ADD COLUMN "key" uuid;
--> statement-breakpoint
ALTER TABLE "task" ALTER COLUMN "key" SET DEFAULT gen_random_uuid();
