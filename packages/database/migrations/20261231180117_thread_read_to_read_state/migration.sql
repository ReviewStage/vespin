-- "thread_read" is declared no longer: its marks move to "read_state", and this release reads and writes them there. The
-- table stays one deployment longer, because the release before this one still uses it while this one migrates; the next
-- release's migration drops it (apps/web/server/README.md, "Dropping a column"). Both tables are locked first, under a
-- short lock_timeout, letting go and backing off between attempts, so no mark lands between the copy and the mirror.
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
			LOCK TABLE "thread_read" IN ACCESS EXCLUSIVE MODE;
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
-- It is no longer synced, so its capture goes now.
DROP TRIGGER IF EXISTS "app_sync_update" ON "thread_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "thread_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_thread_read"();
--> statement-breakpoint
-- The release before this one serves until this one is promoted, and still marks "thread_read". Each write
-- is carried into "read_state": only what that write moved, so an older row never undoes a mark this release made.
CREATE OR REPLACE FUNCTION "thread_read_mirror"() RETURNS trigger LANGUAGE plpgsql AS $thread_read_mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "read_state"
		WHERE "user_id" = OLD."user_id" AND "target_kind" = 'manager_chat_thread' AND "target_id" = OLD."agent_id"::text AND "scope_id" = OLD."thread_id";
		RETURN NULL;
	END IF;

	INSERT INTO "read_state" AS kept ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread", "done_through")
	VALUES (NEW."user_id", 'manager_chat_thread', NEW."agent_id"::text, NEW."thread_id", NEW."read_through", NEW."marked_unread", NEW."done_through")
	ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO UPDATE SET
		"read_through" = CASE
			WHEN NEW."marked_unread" AND (OLD."marked_unread" IS NOT TRUE OR NEW."read_through" < OLD."read_through") THEN NEW."read_through"
			ELSE greatest(kept."read_through", NEW."read_through")
		END,
		"marked_unread" = CASE
			WHEN NEW."marked_unread" IS DISTINCT FROM coalesce(OLD."marked_unread", false) THEN NEW."marked_unread"
			ELSE kept."marked_unread"
		END,
		"done_through" = CASE
			WHEN NEW."done_through" IS NOT DISTINCT FROM OLD."done_through" THEN kept."done_through"
			WHEN NEW."done_through" IS NULL THEN NULL
			ELSE greatest(kept."done_through", NEW."done_through")
		END;
	RETURN NULL;
END
$thread_read_mirror$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "thread_read_mirror" AFTER INSERT OR UPDATE OR DELETE ON "thread_read" FOR EACH ROW EXECUTE FUNCTION "thread_read_mirror"();
--> statement-breakpoint
-- The copy changes no mark, so the capture of "read_state" is off for it rather than logging and notifying once a row.
ALTER TABLE "read_state" DISABLE TRIGGER "app_sync_write";
--> statement-breakpoint
ALTER TABLE "read_state" DISABLE TRIGGER "app_sync_update";
--> statement-breakpoint
-- backfill: a mark "read_state" already holds is newer and is kept, so a second run writes nothing over it.
INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread", "done_through")
SELECT "user_id", 'manager_chat_thread', "agent_id"::text, "thread_id", "read_through", "marked_unread", "done_through"
FROM "thread_read"
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "read_state" ENABLE TRIGGER "app_sync_write";
--> statement-breakpoint
ALTER TABLE "read_state" ENABLE TRIGGER "app_sync_update";
--> statement-breakpoint
-- "read_state" was empty until now, so it is analyzed for a mark to be looked up by its whole key at once.
ANALYZE "read_state";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
