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
			LOCK TABLE "task_follower", "agent_follower" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "follower";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "follower";
--> statement-breakpoint
-- "follower" replaces "task_follower" and "agent_follower", which this release no longer declares, reads or writes.
-- Both stay until the next release's migration drops them (apps/web/server/README.md, "Dropping a column"): the release
-- before this one still reads and writes them while this one migrates, so a trigger copies its writes across.
CREATE TABLE "follower" (
	"target_kind" text,
	"target_id" uuid,
	"user_id" text,
	"machines" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follower_pkey" PRIMARY KEY("target_kind","target_id","user_id"),
	CONSTRAINT "follower_target_kind" CHECK ("target_kind" in ('task', 'agent'))
);
--> statement-breakpoint
CREATE INDEX "follower_user" ON "follower" ("user_id");
--> statement-breakpoint
ALTER TABLE "follower" ADD CONSTRAINT "follower_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "task_follower";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "task_follower";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_task_follower"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "agent_follower";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "agent_follower";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_agent_follower"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "follower_mirror"() RETURNS trigger LANGUAGE plpgsql AS $follower_mirror$
DECLARE
	kind text := TG_ARGV[0];
	id_column text := TG_ARGV[1];
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "follower"
		WHERE "target_kind" = kind AND "target_id" = (to_jsonb(OLD) ->> id_column)::uuid AND "user_id" = OLD."user_id";
	ELSE
		INSERT INTO "follower" ("target_kind", "target_id", "user_id", "machines", "created_at")
		VALUES (kind, (to_jsonb(NEW) ->> id_column)::uuid, NEW."user_id", NEW."machines", NEW."created_at")
		ON CONFLICT ("target_kind", "target_id", "user_id") DO UPDATE SET "machines" = EXCLUDED."machines";
	END IF;
	RETURN NULL;
END
$follower_mirror$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "follower_mirror" AFTER INSERT OR UPDATE OR DELETE ON "task_follower" FOR EACH ROW EXECUTE FUNCTION "follower_mirror"('task', 'task_id');
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "follower_mirror" AFTER INSERT OR UPDATE OR DELETE ON "agent_follower" FOR EACH ROW EXECUTE FUNCTION "follower_mirror"('agent', 'agent_id');
--> statement-breakpoint
INSERT INTO "follower" ("target_kind", "target_id", "user_id", "machines", "created_at")
SELECT 'task', "task_id", "user_id", "machines", "created_at" FROM "task_follower"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "follower" ("target_kind", "target_id", "user_id", "machines", "created_at")
SELECT 'agent', "agent_id", "user_id", "machines", "created_at" FROM "agent_follower"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_follower"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', OLD."target_id"::text), jsonb_build_array('agent', OLD."target_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "task"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "task"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "task"."id" = OLD."target_id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('task', NEW."target_id"::text), jsonb_build_array('agent', NEW."target_id"::text));
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "task"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "task"."organization_id"::text))) AS "sync_lookup"("topic")
			WHERE "task"."id" = NEW."target_id"
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('target_kind', OLD."target_kind", 'target_id', OLD."target_id", 'user_id', OLD."user_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('target_kind', NEW."target_kind", 'target_id', NEW."target_id", 'user_id', NEW."user_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'follower',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "follower" FOR EACH ROW EXECUTE FUNCTION "app_sync_follower"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "follower" FOR EACH ROW WHEN (OLD."target_kind" IS DISTINCT FROM NEW."target_kind" OR OLD."target_id" IS DISTINCT FROM NEW."target_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."machines" IS DISTINCT FROM NEW."machines" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_follower"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
