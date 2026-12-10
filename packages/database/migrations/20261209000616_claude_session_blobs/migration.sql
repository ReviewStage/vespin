-- Expand step of moving the base64 a harness transcript carries out of "claude_session_entries" into the Blob store.
-- An entry names the objects its strings stand in for in "blob_keys", and "blob_bytes" is how many bytes restoring
-- them adds, so a page keeps its byte bound on what it answers. "claude_session_blob" counts the entries naming each
-- key, since a takeover copies an entry, its keys with it, into another conversation; a key no entry names any longer
-- is tombstoned for the sweep's purge. Both columns are nullable with no default, so adding them is a catalog write
-- once the lock is held; the table is written on every transcript line, so it is locked first with short retried
-- attempts, as 20261208202636_attachment_drop_bytea locks "attachment".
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
			LOCK TABLE "claude_session_entries" IN ACCESS EXCLUSIVE MODE;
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
CREATE TABLE "claude_session_blob" (
	"key" text PRIMARY KEY,
	"refs" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_session_blob_refs" CHECK ("refs" >= 0)
);
--> statement-breakpoint
ALTER TABLE "claude_session_entries" ADD COLUMN "blob_keys" text[];
--> statement-breakpoint
ALTER TABLE "claude_session_entries" ADD COLUMN "blob_bytes" bigint;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "claude_session_blob_refs"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP <> 'INSERT' AND OLD."blob_keys" IS NOT NULL THEN
		UPDATE "claude_session_blob" SET "refs" = "refs" - 1
		WHERE "key" = ANY (OLD."blob_keys") AND "refs" > 0;
		WITH "released" AS (
			DELETE FROM "claude_session_blob"
			WHERE "key" = ANY (OLD."blob_keys") AND "refs" = 0
			RETURNING "key"
		)
		INSERT INTO "attachment_blob_tombstone" ("key")
		SELECT "key" FROM "released"
		ON CONFLICT ("key") DO NOTHING;
	END IF;
	IF TG_OP <> 'DELETE' AND NEW."blob_keys" IS NOT NULL THEN
		INSERT INTO "claude_session_blob" ("key", "refs")
		SELECT DISTINCT "named"."key", 1 FROM unnest(NEW."blob_keys") AS "named"("key")
		ON CONFLICT ("key") DO UPDATE SET "refs" = "claude_session_blob"."refs" + 1;
		DELETE FROM "attachment_blob_tombstone" WHERE "key" = ANY (NEW."blob_keys");
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "claude_session_blob_refs_insert" AFTER INSERT ON "claude_session_entries" FOR EACH ROW
	WHEN (NEW."blob_keys" IS NOT NULL)
	EXECUTE FUNCTION "claude_session_blob_refs"();
--> statement-breakpoint
CREATE TRIGGER "claude_session_blob_refs_update" AFTER UPDATE OF "blob_keys" ON "claude_session_entries" FOR EACH ROW
	WHEN (OLD."blob_keys" IS DISTINCT FROM NEW."blob_keys")
	EXECUTE FUNCTION "claude_session_blob_refs"();
--> statement-breakpoint
CREATE TRIGGER "claude_session_blob_refs_delete" AFTER DELETE ON "claude_session_entries" FOR EACH ROW
	WHEN (OLD."blob_keys" IS NOT NULL)
	EXECUTE FUNCTION "claude_session_blob_refs"();
