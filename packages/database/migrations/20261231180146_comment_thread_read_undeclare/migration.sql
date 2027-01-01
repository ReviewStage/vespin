-- "comment_thread_read" is declared no longer: a comment thread's read marks are "read_state" rows of the kind
-- 'comment_thread'. The table stands one deployment longer, because the release before this one still reads and writes
-- it while this one migrates; a later release's migration drops it (apps/web/server/README.md, "Dropping a column").
-- Both tables are locked first, under a short lock_timeout, letting go and backing off between attempts, so no mark lands
-- between the copy and the mirror.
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
			LOCK TABLE "comment_thread_read" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "comment_thread_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "comment_thread_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_comment_thread_read"();
--> statement-breakpoint
-- The release before this one serves until this one is promoted, and still marks "comment_thread_read". Each write
-- is carried into "read_state": only what that write moved, so an older row never undoes a mark this release made.
CREATE OR REPLACE FUNCTION "comment_thread_read_mirror"() RETURNS trigger LANGUAGE plpgsql AS $comment_thread_read_mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "read_state"
		WHERE "user_id" = OLD."user_id" AND "target_kind" = 'comment_thread' AND "target_id" = OLD."thread_id"::text AND "scope_id" = '';
		RETURN NULL;
	END IF;

	INSERT INTO "read_state" AS kept ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
	VALUES (NEW."user_id", 'comment_thread', NEW."thread_id"::text, '', NEW."read_through", NEW."marked_unread")
	ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO UPDATE SET
		"read_through" = greatest(kept."read_through", NEW."read_through"),
		"marked_unread" = CASE
			WHEN NEW."marked_unread" IS DISTINCT FROM coalesce(OLD."marked_unread", false) THEN NEW."marked_unread"
			ELSE kept."marked_unread"
		END;
	RETURN NULL;
END
$comment_thread_read_mirror$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "comment_thread_read_mirror" AFTER INSERT OR UPDATE OR DELETE ON "comment_thread_read" FOR EACH ROW EXECUTE FUNCTION "comment_thread_read_mirror"();
--> statement-breakpoint
-- The copy changes no mark, so the capture of "read_state" is off for it rather than logging and notifying once a row.
ALTER TABLE "read_state" DISABLE TRIGGER "app_sync_write";
--> statement-breakpoint
ALTER TABLE "read_state" DISABLE TRIGGER "app_sync_update";
--> statement-breakpoint
-- backfill: a mark "read_state" already holds is newer and is kept, so a second run writes nothing over it.
INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
SELECT "user_id", 'comment_thread', "thread_id"::text, '', "read_through", "marked_unread"
FROM "comment_thread_read"
ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "read_state" ENABLE TRIGGER "app_sync_write";
--> statement-breakpoint
ALTER TABLE "read_state" ENABLE TRIGGER "app_sync_update";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
