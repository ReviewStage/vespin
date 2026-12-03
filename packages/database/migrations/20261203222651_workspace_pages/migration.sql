-- A page stands in its workspace rather than on its task: `workspace_id` names it, backfilled from the task each
-- row stands on, and `task_id` becomes its origin, nullable so a page may be shown on no task; a task's pages
-- are still deleted with it, and a page on no task lasts until its workspace goes. `workspace_id` stays nullable here, so a service still running the code before it writes on;
-- a later migration backfills what that wrote and makes it NOT NULL. The new foreign keys take SHARE ROW EXCLUSIVE
-- on "organization" and "task", and the column and index the page table's own lock, so all three are taken first,
-- in the order a workspace's delete cascades through them, as 20261202011120_task_manager takes its locks: under a
-- short lock_timeout of its own, letting them go and backing off holding none between attempts.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "organization", "task" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "task_page_version" IN ACCESS EXCLUSIVE MODE;
			RETURN;
		EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
			IF clock_timestamp() > deadline THEN
				RAISE;
			END IF;
		END;
		PERFORM pg_sleep(least(0.2 * attempt, 3) * (0.5 + random()));
	END LOOP;
END
$$;
--> statement-breakpoint
-- With the locks held, no statement below waits on another; one that does gives up rather than
-- queueing live traffic behind it.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "task_page_version";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "task_page_version";
--> statement-breakpoint
ALTER TABLE "task_page_version" DROP CONSTRAINT "plan_page_version_plan_id_plan_id_fk";--> statement-breakpoint
ALTER TABLE "task_page_version" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "task_page_version" ALTER COLUMN "task_id" DROP NOT NULL;--> statement-breakpoint
UPDATE "task_page_version" SET "workspace_id" = "task"."organization_id"
FROM "task"
WHERE "task"."id" = "task_page_version"."task_id";--> statement-breakpoint
CREATE INDEX "task_page_version_workspace" ON "task_page_version" ("workspace_id");--> statement-breakpoint
ALTER TABLE "task_page_version" ADD CONSTRAINT "task_page_version_workspace_id_organization_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_page_version" ADD CONSTRAINT "task_page_version_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_task_page_version"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', OLD."task_id"::text), jsonb_build_array('agent', OLD."agent_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', NEW."task_id"::text), jsonb_build_array('agent', NEW."agent_id"::text));
	END IF;
	FOR sync_topic IN
		SELECT DISTINCT "value" FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL ORDER BY "value"
	LOOP
		IF sync_batch <> '' AND octet_length('{"t":[' || sync_batch || ',' || sync_topic::text || '],"x":"' || sync_txid || '"}') >= 8000 THEN
			PERFORM pg_notify('app_sync', '{"t":[' || sync_batch || '],"x":"' || sync_txid || '"}');
			sync_batch := '';
		END IF;
		sync_batch := CASE WHEN sync_batch = '' THEN sync_topic::text ELSE sync_batch || ',' || sync_topic::text END;
	END LOOP;
	IF sync_batch <> '' THEN
		PERFORM pg_notify('app_sync', '{"t":[' || sync_batch || '],"x":"' || sync_txid || '"}');
	END IF;
	RETURN NULL;
END
$app_sync$;
--> statement-breakpoint
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "task_page_version" FOR EACH ROW EXECUTE FUNCTION "app_sync_task_page_version"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "task_page_version" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."workspace_id" IS DISTINCT FROM NEW."workspace_id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."page_id" IS DISTINCT FROM NEW."page_id" OR OLD."version" IS DISTINCT FROM NEW."version" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."html" IS DISTINCT FROM NEW."html" OR OLD."shown_by" IS DISTINCT FROM NEW."shown_by" OR OLD."at" IS DISTINCT FROM NEW."at") EXECUTE FUNCTION "app_sync_task_page_version"();
