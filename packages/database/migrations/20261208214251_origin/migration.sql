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
			LOCK TABLE "organization", "user", "task", "agent", "automation_run", "inbox_message" IN SHARE ROW EXCLUSIVE MODE;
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
CREATE TABLE "origin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text NOT NULL,
	"kind" text NOT NULL,
	"agent_id" uuid,
	"chat_id" text,
	"slack_channel" text,
	"slack_ts" text,
	"automation_run_id" uuid,
	"requester_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "origin_kind" CHECK ("kind" in ('member_message', 'slack_message', 'automation_run', 'initiative')),
	CONSTRAINT "origin_source" CHECK (("kind" = 'member_message') = ("chat_id" is not null) and ("kind" in ('member_message', 'initiative')) = ("agent_id" is not null) and ("kind" = 'slack_message') = ("slack_channel" is not null) and ("slack_channel" is null) = ("slack_ts" is null) and ("kind" = 'automation_run') = ("automation_run_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "origin_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"origin_id" uuid NOT NULL,
	"subject_kind" text NOT NULL,
	"task_id" uuid,
	"agent_id" uuid,
	"repository" text,
	"pull_request_number" integer,
	"inbox_message_id" uuid,
	"automation_run_id" uuid,
	"how" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "origin_link_kind" CHECK ("subject_kind" in ('task', 'agent', 'pull_request', 'message', 'ask', 'run')),
	CONSTRAINT "origin_link_how" CHECK ("how" in ('named', 'only', 'inferred', 'inherited')),
	CONSTRAINT "origin_link_position" CHECK ("position" >= 0),
	CONSTRAINT "origin_link_subject" CHECK (num_nonnulls("task_id", "agent_id", "pull_request_number", "inbox_message_id", "automation_run_id") = 1 and ("repository" is null) = ("pull_request_number" is null) and "repository" = lower("repository") and ("subject_kind" = 'task') = ("task_id" is not null) and ("subject_kind" = 'agent') = ("agent_id" is not null) and ("subject_kind" = 'pull_request') = ("pull_request_number" is not null) and ("subject_kind" in ('message', 'ask')) = ("inbox_message_id" is not null) and ("subject_kind" = 'run') = ("automation_run_id" is not null))
);
--> statement-breakpoint
CREATE INDEX "origin_organization" ON "origin" ("organization_id");--> statement-breakpoint
CREATE INDEX "origin_agent" ON "origin" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_member_message" ON "origin" ("agent_id","chat_id") WHERE "chat_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_slack_message" ON "origin" ("organization_id","slack_channel","slack_ts") WHERE "slack_ts" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_automation_run" ON "origin" ("automation_run_id") WHERE "automation_run_id" is not null;--> statement-breakpoint
CREATE INDEX "origin_requester" ON "origin" ("requester_user_id") WHERE "requester_user_id" is not null;--> statement-breakpoint
CREATE INDEX "origin_link_origin" ON "origin_link" ("origin_id");--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_task" ON "origin_link" ("task_id","origin_id") WHERE "task_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_task_position" ON "origin_link" ("task_id","position") WHERE "task_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_agent" ON "origin_link" ("agent_id","origin_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_agent_position" ON "origin_link" ("agent_id","position") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_pull_request" ON "origin_link" ("repository","pull_request_number","origin_id") WHERE "pull_request_number" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_pull_request_position" ON "origin_link" ("repository","pull_request_number","position") WHERE "pull_request_number" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_message" ON "origin_link" ("inbox_message_id","origin_id") WHERE "inbox_message_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_message_position" ON "origin_link" ("inbox_message_id","position") WHERE "inbox_message_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_run" ON "origin_link" ("automation_run_id","origin_id") WHERE "automation_run_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "origin_link_run_position" ON "origin_link" ("automation_run_id","position") WHERE "automation_run_id" is not null;--> statement-breakpoint
ALTER TABLE "origin" ADD CONSTRAINT "origin_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "origin" ADD CONSTRAINT "origin_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "origin" ADD CONSTRAINT "origin_automation_run_id_automation_run_id_fkey" FOREIGN KEY ("automation_run_id") REFERENCES "automation_run"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "origin" ADD CONSTRAINT "origin_requester_user_id_user_id_fkey" FOREIGN KEY ("requester_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "origin" ADD CONSTRAINT "origin_member_message_line" FOREIGN KEY ("agent_id","chat_id") REFERENCES "inbox_message"("agent_id","chat_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "origin_link" ADD CONSTRAINT "origin_link_origin_id_origin_id_fkey" FOREIGN KEY ("origin_id") REFERENCES "origin"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "origin_link" ADD CONSTRAINT "origin_link_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "origin_link" ADD CONSTRAINT "origin_link_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "origin_link" ADD CONSTRAINT "origin_link_inbox_message_id_inbox_message_id_fkey" FOREIGN KEY ("inbox_message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "origin_link" ADD CONSTRAINT "origin_link_automation_run_id_automation_run_id_fkey" FOREIGN KEY ("automation_run_id") REFERENCES "automation_run"("id") ON DELETE CASCADE;--> statement-breakpoint
INSERT INTO "origin" ("organization_id", "kind", "agent_id", "chat_id", "requester_user_id")
SELECT DISTINCT ON ("said"."agent_id", "said"."chat_id") "manager"."organization_id", 'member_message', "said"."agent_id", "said"."chat_id", "said"."user_id"
FROM (
	SELECT "from_message" FROM "task" WHERE "from_message" IS NOT NULL
	UNION ALL
	SELECT "from_message" FROM "agent" WHERE "from_message" IS NOT NULL
) AS "named"
INNER JOIN "inbox_message" AS "said" ON "said"."agent_id" = ("named"."from_message"->>'agentId')::uuid AND "said"."chat_id" = "named"."from_message"->>'chatId' AND "said"."author" = 'member'
INNER JOIN "agent" AS "manager" ON "manager"."id" = "said"."agent_id"
ORDER BY "said"."agent_id", "said"."chat_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "origin_link" ("origin_id", "subject_kind", "task_id", "how", "position")
SELECT "origin"."id", 'task', "task"."id", "task"."from_message"->>'how', 0
FROM "task"
INNER JOIN "origin" ON "origin"."agent_id" = ("task"."from_message"->>'agentId')::uuid AND "origin"."chat_id" = "task"."from_message"->>'chatId'
WHERE "task"."from_message" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "origin_link" ("origin_id", "subject_kind", "agent_id", "how", "position")
SELECT "origin"."id", 'agent', "agent"."id", "agent"."from_message"->>'how', 0
FROM "agent"
INNER JOIN "origin" ON "origin"."agent_id" = ("agent"."from_message"->>'agentId')::uuid AND "origin"."chat_id" = "agent"."from_message"->>'chatId'
WHERE "agent"."from_message" IS NOT NULL
ON CONFLICT DO NOTHING;
