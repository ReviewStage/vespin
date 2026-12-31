-- The foreign key locks "conversations" against writes, so both locks are taken first, letting go and
-- backing off between attempts, as 20261227223036 does. Nothing here reads a row: the key is left NOT VALID,
-- and the next folder checks it and builds the index in its own transaction.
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
			LOCK TABLE "conversations" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "claude_session_blob" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "claude_session_blob" ADD COLUMN "conversation_id" uuid;--> statement-breakpoint
ALTER TABLE "claude_session_blob" ADD COLUMN "project_key" text;--> statement-breakpoint
ALTER TABLE "claude_session_blob" ADD COLUMN "session_id" text;--> statement-breakpoint
ALTER TABLE "claude_session_blob" ADD COLUMN "subpath" text;--> statement-breakpoint
ALTER TABLE "claude_session_blob" ADD CONSTRAINT "claude_session_blob_conversation_id_conversations_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL NOT VALID;
