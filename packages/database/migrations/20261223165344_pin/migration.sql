-- The new foreign keys, the capture on github_repository, and the triggers on the three old tables lock
-- tables live traffic writes, so every lock is taken first, in one LOCK in a fixed order, retried under
-- a lock_timeout shorter than Postgres's one-second deadlock_timeout (see 20261029021951).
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
			LOCK TABLE "user", "task", "agent", "github_repository", "agent_pin", "task_pin", "repository_pin" IN SHARE ROW EXCLUSIVE MODE;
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
CREATE TABLE "pin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"agent_id" uuid,
	"task_id" uuid,
	"github_repository_id" bigint,
	"position" text,
	"pinned_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pin_subject" CHECK (num_nonnulls("agent_id", "task_id", "github_repository_id") = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pin_user_agent" ON "pin" ("user_id","agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "pin_user_task" ON "pin" ("user_id","task_id") WHERE "task_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "pin_user_github_repository" ON "pin" ("user_id","github_repository_id") WHERE "github_repository_id" is not null;--> statement-breakpoint
CREATE INDEX "pin_agent" ON "pin" ("agent_id");--> statement-breakpoint
CREATE INDEX "pin_task" ON "pin" ("task_id");--> statement-breakpoint
CREATE INDEX "pin_github_repository" ON "pin" ("github_repository_id");--> statement-breakpoint
ALTER TABLE "pin" ADD CONSTRAINT "pin_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pin" ADD CONSTRAINT "pin_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pin" ADD CONSTRAINT "pin_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "pin" ADD CONSTRAINT "pin_github_repository_id_github_repository_id_fkey" FOREIGN KEY ("github_repository_id") REFERENCES "github_repository"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_pin"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id", 'agent_id', OLD."agent_id", 'task_id', OLD."task_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id", 'agent_id', NEW."agent_id", 'task_id', NEW."task_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'pin',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "pin" FOR EACH ROW EXECUTE FUNCTION "app_sync_pin"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "pin" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."task_id" IS DISTINCT FROM NEW."task_id" OR OLD."github_repository_id" IS DISTINCT FROM NEW."github_repository_id" OR OLD."position" IS DISTINCT FROM NEW."position" OR OLD."pinned_at" IS DISTINCT FROM NEW."pinned_at") EXECUTE FUNCTION "app_sync_pin"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_github_repository"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "pin"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('account', "pin"."user_id"::text))) AS "sync_lookup"("topic")
			WHERE "pin"."github_repository_id" = OLD."id"
		), '[]');
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || coalesce((
			SELECT jsonb_agg("sync_lookup"."topic") FROM "pin"
			CROSS JOIN LATERAL (VALUES (jsonb_build_array('account', "pin"."user_id"::text))) AS "sync_lookup"("topic")
			WHERE "pin"."github_repository_id" = NEW."id"
		), '[]');
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'github_repository',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "github_repository" FOR EACH ROW EXECUTE FUNCTION "app_sync_github_repository"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "github_repository" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."full_name" IS DISTINCT FROM NEW."full_name") EXECUTE FUNCTION "app_sync_github_repository"();
--> statement-breakpoint
-- The build that is live while this one deploys still writes the three old tables: these carry its
-- writes into "pin" until the old tables are dropped.
CREATE FUNCTION "pin_from_agent_pin"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "pin" WHERE "user_id" = OLD."user_id" AND "agent_id" = OLD."agent_id";
	ELSE
		INSERT INTO "pin" ("user_id", "agent_id", "position", "pinned_at")
		VALUES (NEW."user_id", NEW."agent_id", NEW."position", NEW."pinned_at")
		ON CONFLICT ("user_id", "agent_id") WHERE "agent_id" IS NOT NULL DO UPDATE SET "position" = excluded."position";
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "pin_mirror" AFTER INSERT OR UPDATE OR DELETE ON "agent_pin" FOR EACH ROW EXECUTE FUNCTION "pin_from_agent_pin"();
--> statement-breakpoint
CREATE FUNCTION "pin_from_task_pin"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "pin" WHERE "user_id" = OLD."user_id" AND "task_id" = OLD."task_id";
	ELSE
		INSERT INTO "pin" ("user_id", "task_id", "position", "pinned_at")
		VALUES (NEW."user_id", NEW."task_id", NEW."position", NEW."pinned_at")
		ON CONFLICT ("user_id", "task_id") WHERE "task_id" IS NOT NULL DO UPDATE SET "position" = excluded."position";
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "pin_mirror" AFTER INSERT OR UPDATE OR DELETE ON "task_pin" FOR EACH ROW EXECUTE FUNCTION "pin_from_task_pin"();
--> statement-breakpoint
CREATE FUNCTION "pin_from_repository_pin"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "pin" WHERE "user_id" = OLD."user_id" AND "github_repository_id" IN (
			SELECT "id" FROM "github_repository" WHERE lower("full_name") = lower(OLD."repository")
		);
	ELSE
		INSERT INTO "pin" ("user_id", "github_repository_id", "pinned_at")
		SELECT NEW."user_id", "id", NEW."pinned_at" FROM "github_repository"
		WHERE lower("full_name") = lower(NEW."repository")
		ORDER BY "github_updated_at" DESC, "id" DESC LIMIT 1
		ON CONFLICT DO NOTHING;
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "pin_mirror" AFTER INSERT OR UPDATE OR DELETE ON "repository_pin" FOR EACH ROW EXECUTE FUNCTION "pin_from_repository_pin"();
--> statement-breakpoint
-- Production holds 19 pins, so they are copied here, after the capture stands, and every reader hears of them.
INSERT INTO "pin" ("user_id", "agent_id", "position", "pinned_at")
SELECT "user_id", "agent_id", "position", "pinned_at" FROM "agent_pin";
--> statement-breakpoint
INSERT INTO "pin" ("user_id", "task_id", "position", "pinned_at")
SELECT "user_id", "task_id", "position", "pinned_at" FROM "task_pin";
--> statement-breakpoint
INSERT INTO "pin" ("user_id", "github_repository_id", "pinned_at")
SELECT "repository_pin"."user_id", "named"."id", "repository_pin"."pinned_at" FROM "repository_pin"
CROSS JOIN LATERAL (
	SELECT "id" FROM "github_repository" WHERE lower("full_name") = lower("repository_pin"."repository")
	ORDER BY "github_updated_at" DESC, "id" DESC LIMIT 1
) AS "named"
ON CONFLICT DO NOTHING;
