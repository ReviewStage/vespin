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
			LOCK TABLE "agent" IN SHARE ROW EXCLUSIVE MODE;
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
	"due_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sandbox_release_tombstone_names_one" CHECK ("instance_id" is not null or "snapshot_id" is not null)
);
--> statement-breakpoint
CREATE INDEX "sandbox_release_tombstone_due" ON "sandbox_release_tombstone" ("namespace","provider","due_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "agent_sandbox_release_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "sandbox_release_tombstone" ("provider", "namespace", "instance_id", "snapshot_id")
	SELECT "provider", "namespace", "instance_id", "snapshot_id" FROM "agent_session_sandbox"
	WHERE "agent_id" = OLD."id";
	INSERT INTO "sandbox_release_tombstone" ("provider", "namespace", "snapshot_id")
	SELECT coalesce(OLD."started_from" ->> 'snapshotProvider', OLD."sandbox_provider"), coalesce(OLD."started_from" ->> 'snapshotNamespace', ''), OLD."started_from" ->> 'snapshot'
	WHERE coalesce(OLD."started_from" ->> 'snapshotProvider', OLD."sandbox_provider") IS NOT NULL AND OLD."started_from" ->> 'snapshot' IS NOT NULL;
	RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "agent_sandbox_release_tombstone" BEFORE DELETE ON "agent" FOR EACH ROW
	EXECUTE FUNCTION "agent_sandbox_release_tombstone"();
