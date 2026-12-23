-- Each key is added NOT VALID, so the locks last only for the catalog change; the next migration validates them.
-- Adding one locks its parent too, and "messages" and "device" are written constantly, so the locks are taken
-- together in short attempts, the busiest tables last, and a timed-out attempt lets go of all of them.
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
			LOCK TABLE "inbox_message_alias", "github_repository", "github_pull_request_move", "account_preference", "automation", "memory", "memory_recall", "inbox_message", "device", "messages" IN SHARE ROW EXCLUSIVE MODE;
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
ALTER TABLE "automation" ADD CONSTRAINT "automation_runs_on_device_id_device_id_fkey" FOREIGN KEY ("runs_on_device_id") REFERENCES "device"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "github_pull_request_move" ADD CONSTRAINT "github_pull_request_move_WGyFC1mkVSZZ_fkey" FOREIGN KEY ("repository_id") REFERENCES "github_repository"("id") ON DELETE CASCADE NOT VALID;
--> statement-breakpoint
ALTER TABLE "inbox_message_alias" ADD CONSTRAINT "inbox_message_alias_message_id_inbox_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE NOT VALID;
--> statement-breakpoint
ALTER TABLE "memory" ADD CONSTRAINT "memory_message_id_messages_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE SET NULL NOT VALID;
--> statement-breakpoint
ALTER TABLE "memory_recall" ADD CONSTRAINT "memory_recall_message_id_messages_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE NOT VALID;
--> statement-breakpoint
ALTER TABLE "account_preference" ADD CONSTRAINT "account_preference_runs_on_device_id_device_id_fkey" FOREIGN KEY ("runs_on_device_id") REFERENCES "device"("id") ON DELETE SET NULL NOT VALID;
