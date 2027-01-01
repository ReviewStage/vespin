-- "read_state" holds each member's read mark on an agent's chat from this release on, under target_kind 'agent', and
-- "agent_read" is declared and synced no longer. The release before this one still reads and writes it while this one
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
			LOCK TABLE "agent_read" IN ACCESS EXCLUSIVE MODE;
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
SELECT "user_id", 'agent', "agent_id"::text, '', "read_through", "marked_unread"
FROM "agent_read"
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "read_state" ENABLE TRIGGER "app_sync_write", ENABLE TRIGGER "app_sync_update";
--> statement-breakpoint
-- Carries over what the release before this one writes while this one deploys. An update of its row also names a
-- "marked_unread" it did not change, which this release may have moved since, so only a changed one is carried. Marking
-- a chat unread is the one write that moves "read_through" back.
CREATE OR REPLACE FUNCTION "agent_read_mirror"() RETURNS trigger LANGUAGE plpgsql AS $agent_read_mirror$
DECLARE
	marks boolean;
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "read_state"
		WHERE "user_id" = OLD."user_id" AND "target_kind" = 'agent' AND "target_id" = OLD."agent_id"::text AND "scope_id" = '';
		RETURN NULL;
	END IF;
	marks := NEW."marked_unread" IS DISTINCT FROM coalesce(OLD."marked_unread", false) OR NEW."read_through" < OLD."read_through";
	INSERT INTO "read_state" AS "kept" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
	VALUES (NEW."user_id", 'agent', NEW."agent_id"::text, '', NEW."read_through", NEW."marked_unread")
	ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO UPDATE SET
		"read_through" = CASE WHEN marks AND EXCLUDED."marked_unread" THEN EXCLUDED."read_through" ELSE greatest("kept"."read_through", EXCLUDED."read_through") END,
		"marked_unread" = CASE WHEN marks THEN EXCLUDED."marked_unread" ELSE "kept"."marked_unread" END;
	RETURN NULL;
END
$agent_read_mirror$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "agent_read_mirror" AFTER INSERT OR UPDATE OR DELETE ON "agent_read" FOR EACH ROW EXECUTE FUNCTION "agent_read_mirror"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_agent_read"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
