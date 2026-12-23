-- An id beside a discriminator implies it. The converse is not checked, since deleting an agent, automation, or member
-- leaves the discriminator without its id. Each check is added unvalidated, so no table is scanned under these locks;
-- 20261223165119_actor_id_checks_validate scans in a transaction of its own, under a lock that lets writes through.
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
			LOCK TABLE "automation", "description_revision", "task", "messages" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "automation" ADD CONSTRAINT "automation_target_agent" CHECK ("target_agent_id" is null or "target_kind" = 'same-agent') NOT VALID;
--> statement-breakpoint
ALTER TABLE "description_revision" ADD CONSTRAINT "description_revision_agent" CHECK ("agent_id" is null or "actor" = 'agent') NOT VALID;
--> statement-breakpoint
ALTER TABLE "description_revision" ADD CONSTRAINT "description_revision_user" CHECK ("user_id" is null or "actor" = 'developer') NOT VALID;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_agent" CHECK ("sender_agent_id" is null or "sender" is not distinct from 'agent') NOT VALID;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_automation" CHECK ("sender_automation_id" is null or "sender" is not distinct from 'automation') NOT VALID;
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_user" CHECK ("sender_user_id" is null or "sender" is not distinct from 'member') NOT VALID;
--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_creator_agent" CHECK ("creator_agent_id" is null or "creator_actor" = 'agent') NOT VALID;
