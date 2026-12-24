ALTER TABLE "task" ADD COLUMN "key" uuid DEFAULT gen_random_uuid() NOT NULL;
