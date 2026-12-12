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
CREATE TABLE "sandbox_release_tombstone" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"provider" text NOT NULL,
	"namespace" text DEFAULT '' NOT NULL,
	"instance_id" text,
	"snapshot_id" text,
	"due_at" timestamp with time zone DEFAULT now() + interval '10 minutes' NOT NULL,
	CONSTRAINT "sandbox_release_tombstone_names_one" CHECK ("instance_id" is not null or "snapshot_id" is not null)
);
--> statement-breakpoint
CREATE INDEX "sandbox_release_tombstone_due" ON "sandbox_release_tombstone" ("namespace","provider","due_at");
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
		INSERT INTO "sandbox_release_tombstone" ("provider", "namespace", "instance_id", "snapshot_id")
		VALUES (OLD."provider", OLD."namespace", instance, snapshot);
	END IF;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "session_sandbox_release_deleted" AFTER DELETE ON "agent_session_sandbox" FOR EACH ROW
	EXECUTE FUNCTION "session_sandbox_release_tombstone"();
--> statement-breakpoint
CREATE TRIGGER "session_sandbox_release_moved" AFTER UPDATE ON "agent_session_sandbox" FOR EACH ROW
	WHEN (
		OLD."instance_id" IS DISTINCT FROM NEW."instance_id"
		OR OLD."snapshot_id" IS DISTINCT FROM NEW."snapshot_id"
		OR OLD."provider" IS DISTINCT FROM NEW."provider"
		OR OLD."namespace" IS DISTINCT FROM NEW."namespace"
	)
	EXECUTE FUNCTION "session_sandbox_release_tombstone"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "start_snapshot_release_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "sandbox_release_tombstone" ("provider", "namespace", "snapshot_id")
	SELECT coalesce(OLD."started_from" ->> 'snapshotProvider', OLD."sandbox_provider"), coalesce(OLD."started_from" ->> 'snapshotNamespace', ''), OLD."started_from" ->> 'snapshot'
	WHERE coalesce(OLD."started_from" ->> 'snapshotProvider', OLD."sandbox_provider") IS NOT NULL AND OLD."started_from" ->> 'snapshot' IS NOT NULL;
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "start_snapshot_release_deleted" AFTER DELETE ON "agent" FOR EACH ROW
	WHEN ((OLD."started_from" ->> 'snapshot') IS NOT NULL)
	EXECUTE FUNCTION "start_snapshot_release_tombstone"();
--> statement-breakpoint
CREATE TRIGGER "start_snapshot_release_cleared" AFTER UPDATE OF "started_from" ON "agent" FOR EACH ROW
	WHEN ((OLD."started_from" ->> 'snapshot') IS NOT NULL AND (OLD."started_from" ->> 'snapshot') IS DISTINCT FROM (NEW."started_from" ->> 'snapshot'))
	EXECUTE FUNCTION "start_snapshot_release_tombstone"();
