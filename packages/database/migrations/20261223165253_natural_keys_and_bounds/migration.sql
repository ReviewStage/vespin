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
			LOCK TABLE "task_section", "memory", "workspace_repository_run_action", "agent_repository", "agent_wakeup", "account_provider_key", "conversation_usage", "conversation_usage_models", "attachment", "task" IN ACCESS EXCLUSIVE MODE;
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
CREATE UNIQUE INDEX "memory_text" ON "memory" ("organization_id",coalesce("manager_id"::text, ''),md5("text"));--> statement-breakpoint
CREATE UNIQUE INDEX "task_section_title" ON "task_section" ("user_id","organization_id",lower(btrim("title")));--> statement-breakpoint
ALTER TABLE "account_provider_key" ADD CONSTRAINT "account_provider_key_usage_percent_bound" CHECK ("usage_percent" between 0 and 100);--> statement-breakpoint
ALTER TABLE "agent_repository" ADD CONSTRAINT "agent_repository_position_bound" CHECK ("position" >= 0);--> statement-breakpoint
ALTER TABLE "agent_wakeup" ADD CONSTRAINT "agent_wakeup_attempts_bound" CHECK ("attempts" >= 0);--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_bytes_not_negative" CHECK ("byte_count" >= 0);--> statement-breakpoint
ALTER TABLE "conversation_usage" ADD CONSTRAINT "conversation_usage_counts_bound" CHECK ("turns" >= 0 and "input_tokens" >= 0 and "output_tokens" >= 0 and "cached_input_tokens" >= 0);--> statement-breakpoint
ALTER TABLE "conversation_usage_models" ADD CONSTRAINT "conversation_usage_models_counts_bound" CHECK ("input_tokens" >= 0 and "output_tokens" >= 0 and "cached_input_tokens" >= 0 and "cache_write_tokens" >= 0);--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_number_bound" CHECK ("number" > 0);--> statement-breakpoint
ALTER TABLE "workspace_repository_run_action" ADD CONSTRAINT "workspace_repository_run_action_position_bound" CHECK ("position" >= 0);
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
