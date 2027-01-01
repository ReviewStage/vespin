-- "read_state" holds each member's read mark on a task from this release on, under target_kind 'task', and
-- "task_read" is declared and synced no longer. The release before this one still reads and writes it while this one
-- migrates, so a trigger carries its writes over. A later release's migration drops the table and that trigger
-- (apps/web/server/README.md, "Dropping a column").
-- Both tables are locked first, under a short lock_timeout, holding nothing between attempts, so no mark is written
-- between the copy and the trigger.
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
			LOCK TABLE "task_read" IN ACCESS EXCLUSIVE MODE;
			LOCK TABLE "read_state" IN SHARE ROW EXCLUSIVE MODE;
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
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
-- backfill: no mark changes for its reader, so "read_state"'s capture is off while they are copied, and the copy writes
-- no "sync_log" row and wakes no one. A mark already there is newer and is kept, so a second run writes nothing.
ALTER TABLE "read_state" DISABLE TRIGGER "app_sync_write", DISABLE TRIGGER "app_sync_update";
--> statement-breakpoint
INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
SELECT "user_id", 'task', "task_id"::text, '', "read_through", "marked_unread"
FROM "task_read"
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "read_state" ENABLE TRIGGER "app_sync_write", ENABLE TRIGGER "app_sync_update";
--> statement-breakpoint
-- Carries over what the release before this one writes while this one deploys. An update of its row also names a
-- "marked_unread" it did not change, which this release may have moved since, so only a changed one is carried.
CREATE OR REPLACE FUNCTION "task_read_mirror"() RETURNS trigger LANGUAGE plpgsql AS $task_read_mirror$
DECLARE
	marks boolean;
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "read_state"
		WHERE "user_id" = OLD."user_id" AND "target_kind" = 'task' AND "target_id" = OLD."task_id"::text AND "scope_id" = '';
		RETURN NULL;
	END IF;
	marks := NEW."marked_unread" IS DISTINCT FROM coalesce(OLD."marked_unread", false);
	INSERT INTO "read_state" AS "kept" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
	VALUES (NEW."user_id", 'task', NEW."task_id"::text, '', NEW."read_through", NEW."marked_unread")
	ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO UPDATE SET
		"read_through" = greatest("kept"."read_through", EXCLUDED."read_through"),
		"marked_unread" = CASE WHEN marks THEN EXCLUDED."marked_unread" ELSE "kept"."marked_unread" END;
	RETURN NULL;
END
$task_read_mirror$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "task_read_mirror" AFTER INSERT OR UPDATE OR DELETE ON "task_read" FOR EACH ROW EXECUTE FUNCTION "task_read_mirror"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "task_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "task_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_task_read"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
