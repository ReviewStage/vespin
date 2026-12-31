-- Nothing has declared, read or written "device_agent_request", "sandbox_request" or "machine_command" since
-- 20261231044242_command_queue_cutover. Dropping them drops their foreign keys to "user", "agent" and "device", which
-- live traffic uses, so all are locked first, under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "user", "agent", "device", "device_agent_request", "sandbox_request", "machine_command" IN ACCESS EXCLUSIVE MODE;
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
-- Dropping a table fires no row trigger, so a recording only "machine_command" still names is tombstoned here. A file
-- answer needs none: its key is tombstoned before its upload.
INSERT INTO "attachment_blob_tombstone" ("key")
SELECT "recording_blob_key" FROM "machine_command" WHERE "recording_blob_key" IS NOT NULL
ON CONFLICT ("key") DO UPDATE SET "created_at" = least("attachment_blob_tombstone"."created_at", excluded."created_at");
--> statement-breakpoint
DROP TABLE IF EXISTS "device_agent_request";
--> statement-breakpoint
DROP TABLE IF EXISTS "sandbox_request";
--> statement-breakpoint
DROP TABLE IF EXISTS "machine_command";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "command_mirror"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "device_agent_request_blob_tombstone"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "machine_command_blob_tombstone"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_device_agent_request"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_sandbox_request"();
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_machine_command"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
