-- One queue for the three that carry work to a member's machine. Triggers copy each old queue into it, so the
-- deployment that serves until this build is promoted is copied too. The new keys and triggers lock the tables below,
-- so all are taken first, letting go and backing off between attempts.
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
			LOCK TABLE "user", "organization", "agent", "device", "sandbox", "device_agent_request", "sandbox_request", "machine_command" IN SHARE ROW EXCLUSIVE MODE;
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
	"organization_id" text,
	"user_id" text NOT NULL,
	"device_id" uuid,
	"agent_id" uuid,
	"sandbox_id" uuid,
	"sandbox_name" text,
	"args" jsonb,
	"sealed_args" text,
	"command" text,
	"timeout_seconds" integer,
	"result" jsonb,
	"sealed_outcome" text,
	"blob_key" text,
	"blob_bytes" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone,
	"settled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "command_device_created" ON "command" ("device_id","created_at");--> statement-breakpoint
CREATE INDEX "command_user_created" ON "command" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "command_organization" ON "command" ("organization_id") WHERE "organization_id" is not null;--> statement-breakpoint
CREATE INDEX "command_agent" ON "command" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE INDEX "command_sandbox" ON "command" ("sandbox_id") WHERE "sandbox_id" is not null;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_device_id_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "command" ADD CONSTRAINT "command_sandbox_id_sandbox_id_fkey" FOREIGN KEY ("sandbox_id") REFERENCES "sandbox"("id") ON DELETE SET NULL;
--> statement-breakpoint
-- A row is read as jsonb, where a column its table lacks is null. The blob keys are such columns until the migrations
-- that add them to "device_agent_request" and "machine_command" have run. An update never inserts: a deleted member's
-- commands are updated on their way out, once the member they would name is gone. "machine_command" does not say when
-- it settled, so that is when its result is first copied, here and in the backfill below.
CREATE FUNCTION "command_mirror"() RETURNS trigger LANGUAGE plpgsql AS $command_mirror$
DECLARE
	queued jsonb;
BEGIN
	IF TG_OP = 'DELETE' THEN
		DELETE FROM "command" WHERE "id" = OLD."id";
		RETURN NULL;
	END IF;
	queued := to_jsonb(NEW);
	IF TG_OP = 'INSERT' THEN
		INSERT INTO "command" ("id", "family", "kind", "organization_id", "user_id", "device_id", "agent_id", "sandbox_id", "sandbox_name", "args", "sealed_args", "command", "timeout_seconds", "created_at")
		SELECT
			NEW."id",
			CASE TG_TABLE_NAME WHEN 'device_agent_request' THEN 'agent_request' ELSE TG_TABLE_NAME END,
			NEW."kind",
			coalesce("agent"."organization_id", "sandbox"."organization_id"),
			NEW."user_id",
			NEW."device_id",
			(queued ->> 'agent_id')::uuid,
			"sandbox"."id",
			queued ->> 'sandbox_name',
			nullif(queued -> 'args', 'null'),
			queued ->> 'sealed_args',
			queued ->> 'command',
			(queued ->> 'timeout_seconds')::integer,
			coalesce(queued ->> 'created_at', queued ->> 'queued_at')::timestamptz
		FROM (SELECT 1) AS one
		LEFT JOIN "agent" ON "agent"."id" = (queued ->> 'agent_id')::uuid
		LEFT JOIN "sandbox" ON "sandbox"."provider_ref" = queued ->> 'sandbox_name';
	END IF;
	UPDATE "command" SET
		"claimed_at" = NEW."claimed_at",
		"settled_at" = CASE
			WHEN TG_TABLE_NAME <> 'machine_command' THEN coalesce(queued ->> 'settled_at', queued ->> 'answered_at')::timestamptz
			WHEN nullif(queued -> 'result', 'null') IS NOT NULL THEN coalesce("settled_at", now())
		END,
		"result" = nullif(queued -> 'result', 'null'),
		"sealed_outcome" = queued ->> 'sealed_outcome',
		"blob_key" = coalesce(queued ->> 'bytes_blob_key', queued ->> 'recording_blob_key'),
		"blob_bytes" = coalesce(queued ->> 'byte_count', queued ->> 'recording_bytes')::bigint
	WHERE "id" = NEW."id";
	RETURN NULL;
END
$command_mirror$;
--> statement-breakpoint
INSERT INTO "command" ("id", "family", "kind", "organization_id", "user_id", "device_id", "agent_id", "args", "created_at", "claimed_at", "settled_at")
SELECT request."id", 'agent_request', request."kind", "agent"."organization_id", request."user_id", request."device_id", request."agent_id", request."args", request."created_at", request."claimed_at", request."settled_at"
FROM "device_agent_request" AS request
JOIN "agent" ON "agent"."id" = request."agent_id";
--> statement-breakpoint
INSERT INTO "command" ("id", "family", "kind", "organization_id", "user_id", "device_id", "sandbox_id", "sandbox_name", "sealed_args", "sealed_outcome", "created_at", "claimed_at", "settled_at")
SELECT request."id", 'sandbox_request', request."kind", "sandbox"."organization_id", request."user_id", request."device_id", "sandbox"."id", request."sandbox_name", request."sealed_args", request."sealed_outcome", request."created_at", request."claimed_at", request."answered_at"
FROM "sandbox_request" AS request
LEFT JOIN "sandbox" ON "sandbox"."provider_ref" = request."sandbox_name";
--> statement-breakpoint
INSERT INTO "command" ("id", "family", "kind", "organization_id", "user_id", "device_id", "agent_id", "command", "timeout_seconds", "result", "created_at", "claimed_at", "settled_at")
SELECT queued."id", 'machine_command', queued."kind", "agent"."organization_id", queued."user_id", queued."device_id", queued."agent_id", queued."command", queued."timeout_seconds", queued."result", queued."queued_at", queued."claimed_at", CASE WHEN queued."result" IS NOT NULL THEN now() END
FROM "machine_command" AS queued
LEFT JOIN "agent" ON "agent"."id" = queued."agent_id";
--> statement-breakpoint
CREATE TRIGGER "command_mirror" AFTER INSERT OR UPDATE OR DELETE ON "device_agent_request" FOR EACH ROW EXECUTE FUNCTION "command_mirror"();--> statement-breakpoint
CREATE TRIGGER "command_mirror" AFTER INSERT OR UPDATE OR DELETE ON "sandbox_request" FOR EACH ROW EXECUTE FUNCTION "command_mirror"();--> statement-breakpoint
CREATE TRIGGER "command_mirror" AFTER INSERT OR UPDATE OR DELETE ON "machine_command" FOR EACH ROW EXECUTE FUNCTION "command_mirror"();
