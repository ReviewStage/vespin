-- vespin:online conversations inbox_message description_revision voice_call
-- Fills the workspace of every row written before 20261223165437_root_workspace_columns: a conversation's from its
-- agent, or its parent conversation's agent; an Inbox message's from its thread, or the agent whose chat it is in; a
-- description revision's from its task; a voice call's from its agent. A conversation no agent owns keeps null.
DO $$
DECLARE
	last_id uuid := '00000000-0000-0000-0000-000000000000';
	batch uuid[];
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "conversations" WHERE "id" > last_id AND "organization_id" IS NULL
			ORDER BY "id" LIMIT 1000 FOR UPDATE
		) AS "picked";
		EXIT WHEN batch IS NULL;
		UPDATE "conversations" SET "organization_id" = "agent"."organization_id"
			FROM "agent"
			WHERE "conversations"."id" = ANY(batch)
				AND "agent"."conversation_id" = coalesce("conversations"."parent_conversation_id", "conversations"."id");
		last_id := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
	last_id uuid := '00000000-0000-0000-0000-000000000000';
	batch uuid[];
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "inbox_message" WHERE "id" > last_id AND "organization_id" IS NULL
			ORDER BY "id" LIMIT 1000 FOR UPDATE
		) AS "picked";
		EXIT WHEN batch IS NULL;
		UPDATE "inbox_message" SET "organization_id" = coalesce(
			(SELECT "inbox_item"."organization_id" FROM "inbox_item" WHERE "inbox_item"."id" = "inbox_message"."item_id"),
			(SELECT "agent"."organization_id" FROM "agent" WHERE "agent"."id" = "inbox_message"."agent_id")
		) WHERE "id" = ANY(batch);
		last_id := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
	last_id uuid := '00000000-0000-0000-0000-000000000000';
	batch uuid[];
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "task" WHERE "id" > last_id ORDER BY "id" LIMIT 500
		) AS "picked";
		EXIT WHEN batch IS NULL;
		UPDATE "description_revision" SET "organization_id" = "task"."organization_id"
			FROM "task"
			WHERE "task"."id" = "description_revision"."task_id" AND "task"."id" = ANY(batch)
				AND "description_revision"."organization_id" IS NULL;
		last_id := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
	last_id uuid := '00000000-0000-0000-0000-000000000000';
	batch uuid[];
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "voice_call" WHERE "id" > last_id AND "organization_id" IS NULL
			ORDER BY "id" LIMIT 1000 FOR UPDATE
		) AS "picked";
		EXIT WHEN batch IS NULL;
		UPDATE "voice_call" SET "organization_id" = "agent"."organization_id"
			FROM "agent"
			WHERE "voice_call"."id" = ANY(batch) AND "agent"."id" = "voice_call"."agent_id";
		last_id := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END
$$;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "conversations_organization" ON "conversations" ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "inbox_message_organization" ON "inbox_message" ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "description_revision_organization" ON "description_revision" ("organization_id","started_at");--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "voice_call_organization" ON "voice_call" ("organization_id","started_at");
