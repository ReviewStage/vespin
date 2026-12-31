-- "inbox_item_read" moves into "read_state" and is declared no longer. The release before this one still reads and
-- writes the table while this one migrates, so a trigger mirrors its marks until the next release's migration drops
-- both (apps/web/server/README.md, "Dropping a column").
-- The copy runs within the attempt, because its foreign key waits on a "user" row that an account deletion may hold
-- while it waits for these locks: the attempt then gives up, rather than deadlock with it.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
-- backfill: copies every mark. One already in "read_state" only moves forward, and one set unread by hand on either
-- side is left alone, so a second run changes nothing. What a reader sees stays the same, so "read_state"'s
-- capture is off for the copy, which would otherwise log and announce every row.
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "inbox_item_read" IN ACCESS EXCLUSIVE MODE;
			LOCK TABLE "read_state" IN SHARE ROW EXCLUSIVE MODE;
			ALTER TABLE "read_state" DISABLE TRIGGER "app_sync_write";
			ALTER TABLE "read_state" DISABLE TRIGGER "app_sync_update";
			INSERT INTO "read_state" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
			SELECT "user_id", 'inbox_item', "item_id"::text, '', "read_through", "marked_unread"
			FROM "inbox_item_read"
			ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO UPDATE
			SET "read_through" = excluded."read_through"
			WHERE NOT "read_state"."marked_unread"
				AND NOT excluded."marked_unread"
				AND ("read_state"."read_through" IS NULL OR "read_state"."read_through" < excluded."read_through");
			ALTER TABLE "read_state" ENABLE TRIGGER "app_sync_write";
			ALTER TABLE "read_state" ENABLE TRIGGER "app_sync_update";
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
-- Only what the previous release's write changed is mirrored, since the rest of its row may be older than a mark this
-- release made: a read moves the cursor forward, and an unread from an earlier point sets it back. A deleted
-- item's marks go with it, since "read_state" has no foreign key to "inbox_item".
CREATE OR REPLACE FUNCTION "inbox_item_read_mirror"() RETURNS trigger LANGUAGE plpgsql AS $inbox_item_read_mirror$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "read_state"
		WHERE "user_id" = OLD."user_id" AND "target_kind" = 'inbox_item' AND "target_id" = OLD."item_id"::text AND "scope_id" = '';
		RETURN NULL;
	END IF;
	INSERT INTO "read_state" AS "kept" ("user_id", "target_kind", "target_id", "scope_id", "read_through", "marked_unread")
	VALUES (NEW."user_id", 'inbox_item', NEW."item_id"::text, '', NEW."read_through", NEW."marked_unread")
	ON CONFLICT ("user_id", "target_kind", "target_id", "scope_id") DO UPDATE SET
		"read_through" = CASE
			WHEN NEW."marked_unread"
				AND NEW."read_through" IS DISTINCT FROM OLD."read_through"
				AND (OLD."marked_unread" IS NOT TRUE OR NEW."read_through" < OLD."read_through")
				THEN NEW."read_through"
			ELSE greatest("kept"."read_through", NEW."read_through")
		END,
		"marked_unread" = CASE
			WHEN NEW."marked_unread" IS DISTINCT FROM coalesce(OLD."marked_unread", false) THEN NEW."marked_unread"
			ELSE "kept"."marked_unread"
		END;
	RETURN NULL;
END
$inbox_item_read_mirror$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "inbox_item_read_mirror" AFTER INSERT OR UPDATE OR DELETE ON "inbox_item_read" FOR EACH ROW EXECUTE FUNCTION "inbox_item_read_mirror"();
--> statement-breakpoint
-- A mirrored mark notifies its reader through "read_state"'s own capture.
DROP TRIGGER IF EXISTS "app_sync_update" ON "inbox_item_read";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "inbox_item_read";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_inbox_item_read"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
