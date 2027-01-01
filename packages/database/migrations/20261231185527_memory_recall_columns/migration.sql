-- "memory" takes over what "memory_recall" held: when each memory was last recalled, and its recalls on each of the
-- last 30 UTC days. "memory_recall" is declared no longer, but stands until the next release's migration drops it,
-- since the release before this one still writes and reads it while this one migrates.
-- Both tables are locked first, under a short lock_timeout, holding nothing between attempts, so no recall lands
-- between the backfill's read and the trigger that carries later ones over.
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
			LOCK TABLE "memory", "memory_recall" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "memory";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "memory";
--> statement-breakpoint
ALTER TABLE "memory" ADD COLUMN IF NOT EXISTS "last_recalled_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "memory" ADD COLUMN IF NOT EXISTS "recall_counts" jsonb;
--> statement-breakpoint
-- Only a memory with no recall yet is filled, so a second run never overwrites or counts twice.
UPDATE "memory" SET "last_recalled_at" = "recalled"."last_recalled_at", "recall_counts" = "recalled"."recall_counts"
FROM (
	SELECT "memory_id", "organization_id", max("last_recalled_at") AS "last_recalled_at",
		coalesce(
			jsonb_object_agg("day", "recalls") FILTER (WHERE "day" > to_char((now() AT TIME ZONE 'UTC')::date - 30, 'YYYY-MM-DD')),
			'{}'::jsonb
		) AS "recall_counts"
	FROM (
		SELECT "memory_id", "organization_id", to_char("recalled_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "day",
			count(*)::int AS "recalls", max("recalled_at") AS "last_recalled_at"
		FROM "memory_recall"
		GROUP BY 1, 2, 3
	) AS "daily"
	GROUP BY 1, 2
) AS "recalled"
WHERE "memory"."id" = "recalled"."memory_id"
	AND "memory"."organization_id" = "recalled"."organization_id"
	AND "memory"."last_recalled_at" IS NULL;
--> statement-breakpoint
-- The release before this one logs a recall in "memory_recall" alone, until its last instance stops.
CREATE OR REPLACE FUNCTION "memory_recall_carry"() RETURNS trigger LANGUAGE plpgsql AS $memory_recall_carry$
DECLARE
	recalled_day text := to_char(NEW."recalled_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD');
	day_before_window text := to_char((NEW."recalled_at" AT TIME ZONE 'UTC')::date - 30, 'YYYY-MM-DD');
BEGIN
	UPDATE "memory" SET
		"last_recalled_at" = greatest("last_recalled_at", NEW."recalled_at"),
		"recall_counts" = coalesce(
			(SELECT jsonb_object_agg("key", "value") FROM jsonb_each("recall_counts") WHERE "key" > day_before_window),
			'{}'::jsonb
		) || jsonb_build_object(recalled_day, coalesce(("recall_counts" ->> recalled_day)::int, 0) + 1)
	WHERE "id" = NEW."memory_id" AND "organization_id" = NEW."organization_id";
	RETURN NULL;
END
$memory_recall_carry$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "memory_recall_carry" ON "memory_recall";
--> statement-breakpoint
CREATE TRIGGER "memory_recall_carry" AFTER INSERT ON "memory_recall" FOR EACH ROW EXECUTE FUNCTION "memory_recall_carry"();
--> statement-breakpoint
-- A recall wakes readers through "memory"'s own triggers now, whichever release logs it.
DROP TRIGGER IF EXISTS "app_sync_update" ON "memory_recall";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "memory_recall";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_memory_recall"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_memory"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('memory', OLD."organization_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('memory', NEW."organization_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "memory" FOR EACH ROW EXECUTE FUNCTION "app_sync_memory"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "memory" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."text" IS DISTINCT FROM NEW."text" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."message_id" IS DISTINCT FROM NEW."message_id" OR OLD."manager_id" IS DISTINCT FROM NEW."manager_id" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at" OR OLD."pinned_at" IS DISTINCT FROM NEW."pinned_at" OR OLD."last_recalled_at" IS DISTINCT FROM NEW."last_recalled_at" OR OLD."recall_counts" IS DISTINCT FROM NEW."recall_counts") EXECUTE FUNCTION "app_sync_memory"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
