-- The new foreign key locks "user", which live traffic writes, and retiring the old tables' sync locks both of them, so all
-- three are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "task_pin", "agent_pin" IN ACCESS EXCLUSIVE MODE;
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
-- "task_pin" and "agent_pin" stay for the release before this one, which still reads and writes them while this one deploys.
-- A trigger copies its writes across, and the migration that drops both tables drops it too.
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
CREATE OR REPLACE FUNCTION "user_pin_mirror"() RETURNS trigger LANGUAGE plpgsql AS $user_pin_mirror$
DECLARE
	kind text := TG_ARGV[0];
	id_column text := TG_ARGV[1];
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "user_pin"
		WHERE "user_id" = OLD."user_id" AND "target_kind" = kind AND "target_id" = (to_jsonb(OLD) ->> id_column)::uuid;
	ELSE
		INSERT INTO "user_pin" ("user_id", "target_kind", "target_id", "position", "pinned_at")
		VALUES (NEW."user_id", kind, (to_jsonb(NEW) ->> id_column)::uuid, NEW."position", NEW."pinned_at")
		ON CONFLICT ("user_id", "target_kind", "target_id") DO UPDATE SET "position" = EXCLUDED."position";
	END IF;
	RETURN NULL;
END
$user_pin_mirror$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "user_pin_mirror" AFTER INSERT OR UPDATE OR DELETE ON "task_pin" FOR EACH ROW EXECUTE FUNCTION "user_pin_mirror"('task', 'task_id');
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "user_pin_mirror" AFTER INSERT OR UPDATE OR DELETE ON "agent_pin" FOR EACH ROW EXECUTE FUNCTION "user_pin_mirror"('agent', 'agent_id');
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
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
