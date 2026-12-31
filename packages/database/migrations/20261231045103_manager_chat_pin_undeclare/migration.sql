-- "manager_chat_pin" is declared no longer, and this release reads and writes it nowhere. The release before it still
-- writes it while this one migrates, so the table and its "message_mirror_write" trigger stay for the next release's
-- migration to drop, with "message_mirror_pin" and "message_pin_target" (apps/web/server/README.md, "Dropping a
-- column"). Its key on a message's chat id goes now: this release clears that id when a thread is rewound, and no
-- longer clears it from the pin first.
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
			LOCK TABLE "manager_chat_pin", "inbox_message" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "manager_chat_pin" DROP CONSTRAINT "manager_chat_pin_message";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "manager_chat_pin";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "manager_chat_pin";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_manager_chat_pin"();
