-- Expand step of moving harness transcripts out of "claude_session_entries" into the Blob store. One append is one
-- gzipped object, and "claude_session_segment" is the row that names it. "claude_session_blob" keeps counting the rows
-- naming each object, as 20261209000616_claude_session_blobs began: a takeover copies rows, not objects, and an object
-- no row names any longer is tombstoned for the purge. "conversations"."broken_sessions" takes the place of
-- "claude_broken_sessions". Both former tables stay, no longer declared, because the deployment before this one still
-- writes them while this runs; a later migration drops them. The lock on "conversations" is taken first, letting go and
-- backing off between attempts, as 20261227231217_agents_outlive_account does.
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
			LOCK TABLE "conversations" IN ACCESS EXCLUSIVE MODE;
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
CREATE TABLE "claude_session_segment" (
	"id" bigserial PRIMARY KEY,
	"conversation_id" uuid NOT NULL,
	"project_key" text NOT NULL,
	"session_id" text NOT NULL,
	"subpath" text,
	"blob_key" text NOT NULL,
	"byte_count" integer NOT NULL,
	"aside_byte_count" integer NOT NULL,
	"opens" boolean NOT NULL,
	"entry_uuids" text[] NOT NULL,
	"mcp_prefixes" text[] NOT NULL,
	"compacts" boolean NOT NULL,
	"resume_uuid" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "claude_session_segment_key_idx" ON "claude_session_segment" ("conversation_id","session_id","project_key","subpath","id");
--> statement-breakpoint
ALTER TABLE "claude_session_segment" ADD CONSTRAINT "claude_session_segment_conversation_id_conversations_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "broken_sessions" text[] DEFAULT '{}'::text[] NOT NULL;
--> statement-breakpoint
UPDATE "conversations" SET "broken_sessions" = "broken"."sessions"
FROM (
	SELECT "conversation_id", array_agg("session_id") AS "sessions" FROM "claude_broken_sessions" GROUP BY "conversation_id"
) AS "broken"
WHERE "conversations"."id" = "broken"."conversation_id";
--> statement-breakpoint
CREATE FUNCTION "claude_session_segment_blob_ref"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'INSERT' THEN
		INSERT INTO "claude_session_blob" ("key", "refs") VALUES (NEW."blob_key", 1)
		ON CONFLICT ("key") DO UPDATE SET "refs" = "claude_session_blob"."refs" + 1;
		DELETE FROM "attachment_blob_tombstone" WHERE "key" = NEW."blob_key";
	ELSE
		UPDATE "claude_session_blob" SET "refs" = "refs" - 1 WHERE "key" = OLD."blob_key" AND "refs" > 0;
		WITH "released" AS (
			DELETE FROM "claude_session_blob" WHERE "key" = OLD."blob_key" AND "refs" = 0 RETURNING "key"
		)
		INSERT INTO "attachment_blob_tombstone" ("key")
		SELECT "key" FROM "released"
		ON CONFLICT ("key") DO NOTHING;
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "claude_session_segment_blob_ref" AFTER INSERT OR DELETE ON "claude_session_segment" FOR EACH ROW
	EXECUTE FUNCTION "claude_session_segment_blob_ref"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
