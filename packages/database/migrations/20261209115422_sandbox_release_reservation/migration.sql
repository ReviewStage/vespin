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
			LOCK TABLE "agent", "agent_session_sandbox" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "sandbox_release_tombstone" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "sandbox_release_tombstone" ADD COLUMN "session_id" text;
--> statement-breakpoint
ALTER TABLE "sandbox_release_tombstone" ALTER COLUMN "due_at" SET DEFAULT now();
--> statement-breakpoint
CREATE TABLE "session_claim" (
	"session_id" text PRIMARY KEY,
	"holder" uuid NOT NULL,
	"held_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
UPDATE "agent" AS "fork" SET "started_from" = "fork"."started_from" || jsonb_build_object('snapshotProvider', coalesce((
	SELECT "source"."sandbox_provider" FROM "agent" AS "source"
	WHERE "source"."id" = CASE WHEN "fork"."started_from" ->> 'agentId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN ("fork"."started_from" ->> 'agentId')::uuid END
), 'vercel'))
WHERE "fork"."started_from" ->> 'snapshot' IS NOT NULL AND "fork"."started_from" ->> 'snapshotProvider' IS NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "session_sandbox_release_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	moved boolean;
	instance text := OLD."instance_id";
	snapshot text := OLD."snapshot_id";
BEGIN
	IF TG_OP = 'UPDATE' THEN
		moved := OLD."provider" IS DISTINCT FROM NEW."provider" OR OLD."namespace" IS DISTINCT FROM NEW."namespace";
		IF NOT moved AND OLD."instance_id" IS NOT DISTINCT FROM NEW."instance_id" THEN
			instance := NULL;
		END IF;
		IF NOT moved AND OLD."snapshot_id" IS NOT DISTINCT FROM NEW."snapshot_id" THEN
			snapshot := NULL;
		END IF;
	END IF;
	IF instance IS NOT NULL OR snapshot IS NOT NULL THEN
		INSERT INTO "sandbox_release_tombstone" ("provider", "namespace", "instance_id", "snapshot_id", "session_id")
		VALUES (OLD."provider", OLD."namespace", instance, snapshot, OLD."session_id");
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "start_snapshot_release_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "sandbox_release_tombstone" ("provider", "namespace", "snapshot_id", "session_id")
	SELECT
		coalesce(OLD."started_from" ->> 'snapshotProvider', (
			SELECT "source"."sandbox_provider" FROM "agent" AS "source"
			WHERE "source"."id" = CASE WHEN OLD."started_from" ->> 'agentId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (OLD."started_from" ->> 'agentId')::uuid END
		), 'vercel'),
		coalesce(OLD."started_from" ->> 'snapshotNamespace', ''),
		OLD."started_from" ->> 'snapshot',
		(
			SELECT "agent_session_sandbox"."session_id" FROM "agent_session_sandbox"
			WHERE "agent_session_sandbox"."agent_id" = OLD."id"
			ORDER BY "agent_session_sandbox"."recorded_at" DESC
			LIMIT 1
		)
	WHERE OLD."started_from" ->> 'snapshot' IS NOT NULL;
	RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER "start_snapshot_release_deleted" BEFORE DELETE ON "agent" FOR EACH ROW
	WHEN ((OLD."started_from" ->> 'snapshot') IS NOT NULL)
	EXECUTE FUNCTION "start_snapshot_release_tombstone"();
