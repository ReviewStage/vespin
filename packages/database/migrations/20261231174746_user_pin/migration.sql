DROP TRIGGER IF EXISTS "app_sync_update" ON "user_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "user_pin";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_pin" (
	"user_id" text,
	"target_kind" text,
	"target_id" uuid,
	"position" text,
	"pinned_at" timestamp with time zone NOT NULL,
	CONSTRAINT "user_pin_pkey" PRIMARY KEY("user_id","target_kind","target_id"),
	CONSTRAINT "user_pin_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE,
	CONSTRAINT "user_pin_target_kind" CHECK ("target_kind" in ('task', 'agent'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_pin_target" ON "user_pin" ("target_kind","target_id");
--> statement-breakpoint
-- "task_pin" and "agent_pin" stay for the deployment that still serves; a later migration drops them.
DROP TRIGGER IF EXISTS "app_sync_update" ON "task_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "task_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_pin";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_task_pin"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_agent_pin"();
--> statement-breakpoint
INSERT INTO "user_pin" ("user_id", "target_kind", "target_id", "position", "pinned_at")
SELECT "user_id", 'task', "task_id", "position", "pinned_at" FROM "task_pin"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "user_pin" ("user_id", "target_kind", "target_id", "position", "pinned_at")
SELECT "user_id", 'agent', "agent_id", "position", "pinned_at" FROM "agent_pin"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_user_pin"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', OLD."user_id", 'target_kind', OLD."target_kind", 'target_id', OLD."target_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('user_id', NEW."user_id", 'target_kind', NEW."target_kind", 'target_id', NEW."target_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'user_pin',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "user_pin" FOR EACH ROW EXECUTE FUNCTION "app_sync_user_pin"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "user_pin" FOR EACH ROW WHEN (OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."target_kind" IS DISTINCT FROM NEW."target_kind" OR OLD."target_id" IS DISTINCT FROM NEW."target_id" OR OLD."position" IS DISTINCT FROM NEW."position" OR OLD."pinned_at" IS DISTINCT FROM NEW."pinned_at") EXECUTE FUNCTION "app_sync_user_pin"();
