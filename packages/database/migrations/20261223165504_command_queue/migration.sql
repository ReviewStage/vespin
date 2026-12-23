DROP TRIGGER IF EXISTS "app_sync_update" ON "command";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "command";
--> statement-breakpoint
-- Three queues become one table, "command", and each old name stands on as a view over its family of rows. The build
-- runs this while the previous deployment serves, which goes on queueing, claiming and answering through the views, so
-- both deployments claim the same rows. The views, their sync_log trigger and its function go once no deployment names
-- them.
--
-- Dropping the queues and adding the foreign keys lock "user", "device" and "agent", so every lock is taken first,
-- under a short lock_timeout of its own, letting them go and backing off between attempts. The queues hold a handful of
-- rows, since an answered one is deleted.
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
			LOCK TABLE "device_agent_request", "sandbox_request", "machine_command" IN ACCESS EXCLUSIVE MODE;
			LOCK TABLE "user", "device", "agent" IN ACCESS EXCLUSIVE MODE;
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
CREATE TABLE "command" (
	"id" uuid PRIMARY KEY,
	"family" text NOT NULL,
	"kind" text NOT NULL,
	"user_id" text NOT NULL,
	"device_id" uuid,
	"agent_id" uuid,
	"sandbox_name" text,
	"args" jsonb,
	"sealed_args" text,
	"command" text,
	"timeout_seconds" integer,
	"result" jsonb,
	"sealed_outcome" text,
	"bytes" bytea,
	"recording" bytea,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	CONSTRAINT "command_shape" CHECK (case "family"
        when 'agent_request' then "device_id" is not null and "agent_id" is not null and "args" is not null
        when 'sandbox_request' then "device_id" is not null and "sandbox_name" is not null and "sealed_args" is not null
        when 'machine_command' then "timeout_seconds" is not null and "timeout_seconds" > 0
        else false
      end),
	CONSTRAINT "command_settled_claimed" CHECK ("settled_at" is null or "claimed_at" is not null),
	CONSTRAINT "command_recording_bound" CHECK ("recording" is null or octet_length("recording") <= 3300000)
);
--> statement-breakpoint
INSERT INTO "command" ("id", "family", "kind", "user_id", "device_id", "agent_id", "args", "bytes", "created_at", "claimed_at", "settled_at")
SELECT "id", 'agent_request', "kind", "user_id", "device_id", "agent_id", "args", "bytes", "created_at", "claimed_at", "settled_at"
FROM "device_agent_request";
--> statement-breakpoint
INSERT INTO "command" ("id", "family", "kind", "user_id", "device_id", "sandbox_name", "sealed_args", "sealed_outcome", "created_at", "claimed_at", "settled_at")
SELECT "id", 'sandbox_request', "kind", "user_id", "device_id", "sandbox_name", "sealed_args", "sealed_outcome", "created_at", "claimed_at", "answered_at"
FROM "sandbox_request";
--> statement-breakpoint
INSERT INTO "command" ("id", "family", "kind", "user_id", "device_id", "agent_id", "command", "timeout_seconds", "result", "recording", "created_at", "claimed_at", "settled_at")
SELECT "id", 'machine_command', "kind", "user_id", "device_id", "agent_id", "command", "timeout_seconds", "result", "recording", "queued_at", "claimed_at", CASE WHEN "result" IS NOT NULL THEN "claimed_at" END
FROM "machine_command";
--> statement-breakpoint
DROP TABLE "device_agent_request";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_device_agent_request"();
--> statement-breakpoint
DROP TABLE "sandbox_request";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_sandbox_request"();
--> statement-breakpoint
DROP TABLE "machine_command";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_machine_command"();
--> statement-breakpoint
CREATE INDEX "command_waiting" ON "command" ("device_id","created_at") WHERE "claimed_at" is null;
--> statement-breakpoint
CREATE INDEX "command_user_created" ON "command" ("user_id","created_at");
--> statement-breakpoint
CREATE INDEX "command_agent" ON "command" ("agent_id");
--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE VIEW "device_agent_request" AS
SELECT "id", "agent_id", "user_id", "device_id", "kind", "args", "bytes", "created_at", "claimed_at", "settled_at", "family"
FROM "command" WHERE "family" = 'agent_request';
--> statement-breakpoint
ALTER VIEW "device_agent_request" ALTER COLUMN "family" SET DEFAULT 'agent_request';
--> statement-breakpoint
CREATE VIEW "sandbox_request" AS
SELECT "id", "user_id", "device_id", "sandbox_name", "kind", "sealed_args", "sealed_outcome", "created_at", "claimed_at", "settled_at" AS "answered_at", "family"
FROM "command" WHERE "family" = 'sandbox_request';
--> statement-breakpoint
ALTER VIEW "sandbox_request" ALTER COLUMN "family" SET DEFAULT 'sandbox_request';
--> statement-breakpoint
CREATE VIEW "machine_command" AS
SELECT "id", "user_id", "device_id", "agent_id", "kind", "command", "timeout_seconds", "created_at" AS "queued_at", "claimed_at", "result", "recording", "family"
FROM "command" WHERE "family" = 'machine_command';
--> statement-breakpoint
ALTER VIEW "machine_command" ALTER COLUMN "family" SET DEFAULT 'machine_command';
--> statement-breakpoint
-- The previous deployment's live read of a machine's commands follows sync_log by the old name.
CREATE FUNCTION "command_log_former_name"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	moved "command" := coalesce(NEW, OLD);
BEGIN
	IF moved."family" = 'machine_command' THEN
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") VALUES (
			pg_current_xact_id()::text::bigint,
			'machine_command',
			jsonb_build_array(jsonb_build_object('id', moved."id")),
			jsonb_build_array(jsonb_build_array('account', moved."user_id"))
		);
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "command_log_former_name" AFTER INSERT OR DELETE OR UPDATE OF "claimed_at" ON "command"
FOR EACH ROW EXECUTE FUNCTION "command_log_former_name"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_command"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text), jsonb_build_array('device', OLD."device_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text), jsonb_build_array('device', NEW."device_id"::text));
	END IF;
	IF (OLD."family" = 'machine_command' OR NEW."family" = 'machine_command') THEN
		IF TG_OP <> 'INSERT' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
		END IF;
		IF TG_OP <> 'DELETE' THEN
			sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
		END IF;
		INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
			pg_current_xact_id()::text::bigint, 'command',
			(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
			coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "command" FOR EACH ROW EXECUTE FUNCTION "app_sync_command"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "command" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."family" IS DISTINCT FROM NEW."family" OR OLD."kind" IS DISTINCT FROM NEW."kind" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."device_id" IS DISTINCT FROM NEW."device_id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."sandbox_name" IS DISTINCT FROM NEW."sandbox_name" OR OLD."args" IS DISTINCT FROM NEW."args" OR OLD."command" IS DISTINCT FROM NEW."command" OR OLD."timeout_seconds" IS DISTINCT FROM NEW."timeout_seconds" OR OLD."result" IS DISTINCT FROM NEW."result" OR OLD."sealed_outcome" IS DISTINCT FROM NEW."sealed_outcome" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."claimed_at" IS DISTINCT FROM NEW."claimed_at" OR OLD."settled_at" IS DISTINCT FROM NEW."settled_at") EXECUTE FUNCTION "app_sync_command"();
