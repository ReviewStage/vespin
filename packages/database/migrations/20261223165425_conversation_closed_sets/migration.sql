-- One LOCK, retried under a short lock_timeout and holding nothing between tries, as 20261029021951 does.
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
			LOCK TABLE "turns", "messages", "conversations" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "turns"
	ADD CONSTRAINT "turns_origin_known" CHECK ("origin" in ('typed', 'spoken', 'transcript_change', 'child', 'child_completion')) NOT VALID,
	ADD CONSTRAINT "turns_status_known" CHECK ("status" in ('queued', 'running', 'settled', 'cancelled', 'failed', 'canceled')) NOT VALID,
	ADD CONSTRAINT "turns_payer_known" CHECK ("payer" in ('claude_plan', 'chatgpt_plan', 'gemini_plan', 'api_key', 'app', 'mac_sign_in')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "messages"
	ADD CONSTRAINT "messages_role_known" CHECK ("role" in ('user', 'assistant', 'system')) NOT VALID,
	ADD CONSTRAINT "messages_sender_known" CHECK ("sender" in ('member', 'app', 'automation', 'github', 'slack', 'agent')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "conversations"
	ADD CONSTRAINT "conversations_kind_known" CHECK ("kind" in ('main', 'observed', 'child', 'agent')) NOT VALID,
	ADD CONSTRAINT "conversations_runtime_known" CHECK ("runtime" in ('eve', 'claude_code', 'codex', 'cursor', 'gemini')) NOT VALID;
