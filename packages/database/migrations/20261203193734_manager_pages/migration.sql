-- A Manager stands on no task, so a page it shows in its chat stands on the Manager itself: `task_id` may be null where
-- `manager_id` names the Manager, and exactly one of the two stands (`task_page_version_owner`). Every row standing now is on
-- a task, so the check holds as it is added. A Manager's pages go with it, by the foreign key's cascade.
DROP TRIGGER IF EXISTS "app_sync_update" ON "task_page_version";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "task_page_version";
--> statement-breakpoint
ALTER TABLE "task_page_version" ADD COLUMN "manager_id" uuid;--> statement-breakpoint
ALTER TABLE "task_page_version" ALTER COLUMN "task_id" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "task_page_version_manager" ON "task_page_version" ("manager_id");--> statement-breakpoint
ALTER TABLE "task_page_version" ADD CONSTRAINT "task_page_version_manager_id_agent_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "task_page_version" ADD CONSTRAINT "task_page_version_owner" CHECK (num_nonnulls("task_id", "manager_id") = 1);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_task_page_version"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', OLD."task_id"::text), jsonb_build_array('agent', OLD."agent_id"::text), jsonb_build_array('agent', OLD."manager_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', NEW."task_id"::text), jsonb_build_array('agent', NEW."agent_id"::text), jsonb_build_array('agent', NEW."manager_id"::text));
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
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "task_page_version" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."manager_id" IS DISTINCT FROM NEW."manager_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."page_id" IS DISTINCT FROM NEW."page_id" OR OLD."version" IS DISTINCT FROM NEW."version" OR OLD."title" IS DISTINCT FROM NEW."title" OR OLD."html" IS DISTINCT FROM NEW."html" OR OLD."shown_by" IS DISTINCT FROM NEW."shown_by" OR OLD."at" IS DISTINCT FROM NEW."at") EXECUTE FUNCTION "app_sync_task_page_version"();
