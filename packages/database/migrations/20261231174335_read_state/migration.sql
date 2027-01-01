-- The new table's key to "user" locks "user" against writes, so that lock is taken first, under a short
-- lock_timeout, letting go and backing off between attempts.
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
			LOCK TABLE "user" IN SHARE ROW EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "read_state";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "read_state";
--> statement-breakpoint
CREATE TABLE "read_state" (
	"user_id" text,
	"target_kind" text,
	"target_id" text,
	"scope_id" text DEFAULT '',
	"read_through" timestamp with time zone,
	"marked_unread" boolean DEFAULT false NOT NULL,
	"done_through" timestamp with time zone,
	CONSTRAINT "read_state_pkey" PRIMARY KEY("user_id","target_kind","target_id","scope_id"),
	CONSTRAINT "read_state_target_kind" CHECK ("target_kind" in ('agent', 'task', 'comment_thread', 'inbox_item', 'manager_chat_thread'))
);
--> statement-breakpoint
CREATE INDEX "read_state_target" ON "read_state" ("target_kind","target_id");--> statement-breakpoint
ALTER TABLE "read_state" ADD CONSTRAINT "read_state_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_read_state"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('account-inbox', OLD."user_id"::text));
		IF OLD."target_kind" = 'inbox_item' THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
				WHERE "inbox_item"."id" = OLD."target_id"::uuid
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('account-inbox', NEW."user_id"::text));
		IF NEW."target_kind" = 'inbox_item' THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "inbox_item"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('task', "inbox_item"."task_id"::text)), (jsonb_build_array('agent', "inbox_item"."agent_id"::text))) AS "sync_lookup"("topic")
				WHERE "inbox_item"."id" = NEW."target_id"::uuid
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', OLD."user_id", 'target_kind', OLD."target_kind", 'target_id', OLD."target_id", 'scope_id', OLD."scope_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', NEW."user_id", 'target_kind', NEW."target_kind", 'target_id', NEW."target_id", 'scope_id', NEW."scope_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'read_state',
		(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
		coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "read_state" FOR EACH ROW EXECUTE FUNCTION "app_sync_read_state"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "read_state" FOR EACH ROW WHEN (OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."target_kind" IS DISTINCT FROM NEW."target_kind" OR OLD."target_id" IS DISTINCT FROM NEW."target_id" OR OLD."scope_id" IS DISTINCT FROM NEW."scope_id" OR OLD."read_through" IS DISTINCT FROM NEW."read_through" OR OLD."marked_unread" IS DISTINCT FROM NEW."marked_unread" OR OLD."done_through" IS DISTINCT FROM NEW."done_through") EXECUTE FUNCTION "app_sync_read_state"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
