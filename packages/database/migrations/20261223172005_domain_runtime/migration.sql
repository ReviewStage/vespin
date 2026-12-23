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
			LOCK TABLE "public"."device", "public"."machine_command_ask", "public"."machine_command_listener", "public"."machine_command_device_listener", "public"."device_agent_line", "public"."host_pairing", "public"."host_pairing_guess", "public"."host_workspace_seed", "public"."host_workspace_seed_failure", "public"."sandbox_terminal_lease", "public"."workspace_sandbox_script_run", "public"."mac_app_icon", "public"."agent_sandbox", "public"."host_sandbox", "public"."sandbox_owner", "public"."agent_sandbox_terminal", "public"."agent_sandbox_beat", "public"."device_agent_request", "public"."sandbox_request", "public"."machine_command", "public"."agent_session_sandbox", "public"."session_claim", "public"."base_snapshot", "public"."workspace_seed", "public"."sandbox_namespace_record", "public"."sandbox_release_tombstone" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "public"."device" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."device" AS SELECT * FROM "runtime"."device";
--> statement-breakpoint
ALTER TABLE "public"."machine_command_ask" SET SCHEMA "runtime";
--> statement-breakpoint
ALTER TABLE "runtime"."machine_command_ask" RENAME TO "command_ask";
--> statement-breakpoint
ALTER TABLE "runtime"."command_ask" RENAME CONSTRAINT "machine_command_ask_user_id_user_id_fkey" TO "command_ask_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."command_ask" RENAME CONSTRAINT "machine_command_ask_device_id_device_id_fkey" TO "command_ask_device_id_device_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."command_ask" RENAME CONSTRAINT "machine_command_ask_agent_id_agent_id_fkey" TO "command_ask_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."command_ask" RENAME CONSTRAINT "machine_command_ask_pkey" TO "command_ask_pkey";
--> statement-breakpoint
CREATE VIEW "public"."machine_command_ask" AS SELECT * FROM "runtime"."command_ask";
--> statement-breakpoint
ALTER TABLE "public"."machine_command_listener" SET SCHEMA "runtime";
--> statement-breakpoint
ALTER TABLE "runtime"."machine_command_listener" RENAME TO "command_listener";
--> statement-breakpoint
ALTER TABLE "runtime"."command_listener" RENAME CONSTRAINT "mac_command_listener_user_id_user_id_fk" TO "command_listener_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."command_listener" RENAME CONSTRAINT "mac_command_listener_pkey" TO "command_listener_pkey";
--> statement-breakpoint
CREATE VIEW "public"."machine_command_listener" AS SELECT * FROM "runtime"."command_listener";
--> statement-breakpoint
ALTER TABLE "public"."machine_command_device_listener" SET SCHEMA "runtime";
--> statement-breakpoint
ALTER TABLE "runtime"."machine_command_device_listener" RENAME TO "command_device_listener";
--> statement-breakpoint
ALTER TABLE "runtime"."command_device_listener" RENAME CONSTRAINT "mac_command_device_listener_device_id_device_id_fkey" TO "command_device_listener_device_id_device_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."command_device_listener" RENAME CONSTRAINT "mac_command_device_listener_pkey" TO "command_device_listener_pkey";
--> statement-breakpoint
CREATE VIEW "public"."machine_command_device_listener" AS SELECT * FROM "runtime"."command_device_listener";
--> statement-breakpoint
ALTER TABLE "public"."device_agent_line" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."device_agent_line" AS SELECT * FROM "runtime"."device_agent_line";
--> statement-breakpoint
ALTER TABLE "public"."host_pairing" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."host_pairing" AS SELECT * FROM "runtime"."host_pairing";
--> statement-breakpoint
ALTER TABLE "public"."host_pairing_guess" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."host_pairing_guess" AS SELECT * FROM "runtime"."host_pairing_guess";
--> statement-breakpoint
ALTER TABLE "public"."host_workspace_seed" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."host_workspace_seed" AS SELECT * FROM "runtime"."host_workspace_seed";
--> statement-breakpoint
ALTER TABLE "public"."host_workspace_seed_failure" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."host_workspace_seed_failure" AS SELECT * FROM "runtime"."host_workspace_seed_failure";
--> statement-breakpoint
ALTER TABLE "public"."sandbox_terminal_lease" SET SCHEMA "runtime";
--> statement-breakpoint
ALTER TABLE "runtime"."sandbox_terminal_lease" RENAME CONSTRAINT "sandbox_terminal_lease_conversation_id_conversations_id_fkey" TO "sandbox_terminal_lease_conversation_id_conversation_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."sandbox_terminal_lease" AS SELECT * FROM "runtime"."sandbox_terminal_lease";
--> statement-breakpoint
ALTER TABLE "public"."workspace_sandbox_script_run" SET SCHEMA "runtime";
--> statement-breakpoint
ALTER TABLE "runtime"."workspace_sandbox_script_run" RENAME TO "sandbox_script_run";
--> statement-breakpoint
ALTER TABLE "runtime"."sandbox_script_run" RENAME CONSTRAINT "workspace_sandbox_script_run_ZQP6CE7HO41B_fkey" TO "sandbox_script_run_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."sandbox_script_run" RENAME CONSTRAINT "workspace_sandbox_script_run_agent_id_agent_id_fkey" TO "sandbox_script_run_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."sandbox_script_run" RENAME CONSTRAINT "workspace_sandbox_script_run_pkey" TO "sandbox_script_run_pkey";
--> statement-breakpoint
CREATE VIEW "public"."workspace_sandbox_script_run" AS SELECT * FROM "runtime"."sandbox_script_run";
--> statement-breakpoint
ALTER TABLE "public"."mac_app_icon" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."mac_app_icon" AS SELECT * FROM "runtime"."mac_app_icon";
--> statement-breakpoint
ALTER TABLE "public"."agent_sandbox" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."agent_sandbox" AS SELECT * FROM "runtime"."agent_sandbox";
--> statement-breakpoint
ALTER TABLE "public"."host_sandbox" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."host_sandbox" AS SELECT * FROM "runtime"."host_sandbox";
--> statement-breakpoint
ALTER TABLE "public"."sandbox_owner" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."sandbox_owner" AS SELECT * FROM "runtime"."sandbox_owner";
--> statement-breakpoint
ALTER TABLE "public"."agent_sandbox_terminal" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."agent_sandbox_terminal" AS SELECT * FROM "runtime"."agent_sandbox_terminal";
--> statement-breakpoint
ALTER TABLE "public"."agent_sandbox_beat" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."agent_sandbox_beat" AS SELECT * FROM "runtime"."agent_sandbox_beat";
--> statement-breakpoint
ALTER TABLE "public"."device_agent_request" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."device_agent_request" AS SELECT * FROM "runtime"."device_agent_request";
--> statement-breakpoint
ALTER TABLE "public"."sandbox_request" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."sandbox_request" AS SELECT * FROM "runtime"."sandbox_request";
--> statement-breakpoint
ALTER TABLE "public"."machine_command" SET SCHEMA "runtime";
--> statement-breakpoint
ALTER TABLE "runtime"."machine_command" RENAME CONSTRAINT "mac_command_user_id_user_id_fk" TO "machine_command_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."machine_command" RENAME CONSTRAINT "mac_command_device_id_device_id_fkey" TO "machine_command_device_id_device_id_fkey";
--> statement-breakpoint
ALTER TABLE "runtime"."machine_command" RENAME CONSTRAINT "mac_command_pkey" TO "machine_command_pkey";
--> statement-breakpoint
CREATE VIEW "public"."machine_command" AS SELECT * FROM "runtime"."machine_command";
--> statement-breakpoint
ALTER TABLE "public"."agent_session_sandbox" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."agent_session_sandbox" AS SELECT * FROM "runtime"."agent_session_sandbox";
--> statement-breakpoint
ALTER TABLE "public"."session_claim" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."session_claim" AS SELECT * FROM "runtime"."session_claim";
--> statement-breakpoint
ALTER TABLE "public"."base_snapshot" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."base_snapshot" AS SELECT * FROM "runtime"."base_snapshot";
--> statement-breakpoint
ALTER TABLE "public"."workspace_seed" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."workspace_seed" AS SELECT * FROM "runtime"."workspace_seed";
--> statement-breakpoint
ALTER TABLE "public"."sandbox_namespace_record" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."sandbox_namespace_record" AS SELECT * FROM "runtime"."sandbox_namespace_record";
--> statement-breakpoint
ALTER TABLE "public"."sandbox_release_tombstone" SET SCHEMA "runtime";
--> statement-breakpoint
CREATE VIEW "public"."sandbox_release_tombstone" AS SELECT * FROM "runtime"."sandbox_release_tombstone";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."session_sandbox_release_tombstone"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
		INSERT INTO "runtime"."sandbox_release_tombstone" ("provider", "namespace", "instance_id", "snapshot_id", "session_id")
		VALUES (OLD."provider", OLD."namespace", instance, snapshot, OLD."session_id");
	END IF;
	RETURN NULL;
END
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."start_snapshot_release_tombstone"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
	INSERT INTO "runtime"."sandbox_release_tombstone" ("provider", "namespace", "snapshot_id", "session_id")
	SELECT
		coalesce(OLD."started_from" ->> 'snapshotProvider', (
			SELECT "source"."sandbox_provider" FROM "agents"."agent" AS "source"
			WHERE "source"."id" = CASE WHEN OLD."started_from" ->> 'agentId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (OLD."started_from" ->> 'agentId')::uuid END
		), 'vercel'),
		coalesce(OLD."started_from" ->> 'snapshotNamespace', ''),
		OLD."started_from" ->> 'snapshot',
		(
			SELECT "agent_session_sandbox"."session_id" FROM "runtime"."agent_session_sandbox"
			WHERE "agent_session_sandbox"."agent_id" = OLD."id"
			ORDER BY "agent_session_sandbox"."recorded_at" DESC
			LIMIT 1
		)
	WHERE OLD."started_from" ->> 'snapshot' IS NOT NULL;
	RETURN OLD;
END
$function$;
