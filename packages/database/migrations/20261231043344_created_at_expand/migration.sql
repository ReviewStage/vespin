-- no-transaction
-- The release before this one still reads and writes "at" until this deploy is promoted, so both
-- columns stand and a trigger keeps them equal. "sync_log" needs no trigger: no insert names either
-- column, and both default to the transaction's now(). Each statement commits alone because writers
-- lock "sync_log" both before and after the other two, so holding two at once could deadlock.
SET lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "description_revision" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task_page_version" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sync_log" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sync_log" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "created_at_mirror"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'INSERT' THEN
		NEW."created_at" := coalesce(NEW."created_at", NEW."at");
		NEW."at" := NEW."created_at";
	ELSIF NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
		NEW."at" := NEW."created_at";
	ELSE
		NEW."created_at" := NEW."at";
	END IF;
	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "created_at_mirror" BEFORE INSERT OR UPDATE ON "description_revision" FOR EACH ROW EXECUTE FUNCTION "created_at_mirror"();--> statement-breakpoint
CREATE OR REPLACE TRIGGER "created_at_mirror" BEFORE INSERT OR UPDATE ON "task_page_version" FOR EACH ROW EXECUTE FUNCTION "created_at_mirror"();--> statement-breakpoint
-- Every row written from here on has a value, so the pages standing now hold all that lack one.
-- Sync does not watch "created_at" until the next migration, so this wakes no reader.
DO $$
DECLARE
	target regclass;
	pages bigint;
	page bigint;
BEGIN
	FOREACH target IN ARRAY ARRAY['description_revision', 'task_page_version', 'sync_log']::regclass[] LOOP
		pages := pg_relation_size(target) / current_setting('block_size')::bigint;
		page := 0;
		WHILE page < pages LOOP
			EXECUTE format(
				'UPDATE %s SET "created_at" = "at" WHERE ctid >= ''(%s,0)'' AND ctid < ''(%s,0)'' AND "created_at" IS NULL',
				target, page, page + 1000
			);
			COMMIT;
			page := page + 1000;
		END LOOP;
	END LOOP;
END
$$;
--> statement-breakpoint
-- A validated check lets SET NOT NULL skip its scan, which would block every writer.
ALTER TABLE "description_revision" DROP CONSTRAINT IF EXISTS "created_at_set", ADD CONSTRAINT "created_at_set" CHECK ("created_at" IS NOT NULL) NOT VALID;--> statement-breakpoint
ALTER TABLE "description_revision" VALIDATE CONSTRAINT "created_at_set";--> statement-breakpoint
ALTER TABLE "description_revision" ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "description_revision" DROP CONSTRAINT "created_at_set";--> statement-breakpoint
ALTER TABLE "task_page_version" DROP CONSTRAINT IF EXISTS "created_at_set", ADD CONSTRAINT "created_at_set" CHECK ("created_at" IS NOT NULL) NOT VALID;--> statement-breakpoint
ALTER TABLE "task_page_version" VALIDATE CONSTRAINT "created_at_set";--> statement-breakpoint
ALTER TABLE "task_page_version" ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "task_page_version" DROP CONSTRAINT "created_at_set";--> statement-breakpoint
ALTER TABLE "sync_log" DROP CONSTRAINT IF EXISTS "created_at_set", ADD CONSTRAINT "created_at_set" CHECK ("created_at" IS NOT NULL) NOT VALID;--> statement-breakpoint
ALTER TABLE "sync_log" VALIDATE CONSTRAINT "created_at_set";--> statement-breakpoint
ALTER TABLE "sync_log" ALTER COLUMN "created_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_log" DROP CONSTRAINT "created_at_set";--> statement-breakpoint
RESET lock_timeout;
