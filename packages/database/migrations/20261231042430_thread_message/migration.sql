-- Every foreign key locks the table it references against writes, so all of them are locked first, under a short
-- lock_timeout, letting go and backing off between attempts. The two tables are new and empty, so the locks last
-- only for the catalog change.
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
			LOCK TABLE "organization", "user", "task", "agent", "automation", "conversations", "turns", "inbox_item", "attachment" IN SHARE ROW EXCLUSIVE MODE;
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
CREATE TABLE "message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"thread_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"client_key" text,
	"chat_id" text,
	"inbox_item_id" uuid,
	"role" text NOT NULL,
	"entry_kind" text,
	"author_kind" text,
	"author_user_id" text,
	"author_agent_id" uuid,
	"author_automation_id" uuid,
	"author_model" text,
	"external_author" jsonb,
	"via_client_id" text,
	"addressee_user_id" text,
	"asked_actor" text,
	"asked_agent_id" uuid,
	"metadata" jsonb,
	"text" text,
	"item_text" text,
	"ask" jsonb,
	"answers" jsonb,
	"edit_history" jsonb,
	"intent" text,
	"suggestion" text,
	"slack_unsent" text,
	"broadcast" boolean DEFAULT false NOT NULL,
	"growing" boolean DEFAULT false NOT NULL,
	"turn_id" uuid,
	"awaits_turn_id" uuid,
	"taken_after_step" integer,
	"line_id" uuid,
	"revision" bigint,
	"created_at" timestamp with time zone NOT NULL,
	"placed_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"edited_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"pinned_at" timestamp with time zone,
	"pinned_by_user_id" text,
	"pinned_by_agent_id" uuid,
	CONSTRAINT "message_thread_seq" UNIQUE("thread_id","seq"),
	CONSTRAINT "message_pin" CHECK (num_nonnulls("pinned_by_user_id", "pinned_by_agent_id") <= 1 and ("pinned_at" is not null or num_nonnulls("pinned_by_user_id", "pinned_by_agent_id") = 0))
);
--> statement-breakpoint
CREATE TABLE "thread" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text,
	"kind" text NOT NULL,
	"conversation_id" uuid,
	"agent_id" uuid,
	"parent_message_id" uuid,
	"inbox_item_id" uuid,
	"task_id" uuid,
	"attachment_id" uuid,
	"page_id" uuid,
	"page_version" integer,
	"page_element" text,
	"scope" text,
	"quote" text,
	"anchor_from" integer,
	"anchor_to" integer,
	"section" text,
	"media_id" text,
	"media_region" jsonb,
	"media_timestamp_ms" integer,
	"status" text,
	"revision" integer,
	"thread_summary" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "thread_organization_of_comment" CHECK (("organization_id" is not null) = ("kind" = 'description_comment')),
	CONSTRAINT "thread_anchor" CHECK (case "kind"
        when 'transcript' then "conversation_id" is not null and num_nonnulls("agent_id", "inbox_item_id", "task_id", "attachment_id", "page_id") = 0
        when 'manager_chat' then "agent_id" is not null and num_nonnulls("conversation_id", "inbox_item_id", "task_id", "attachment_id", "page_id") = 0
        when 'inbox' then "inbox_item_id" is not null and num_nonnulls("conversation_id", "agent_id", "task_id", "attachment_id", "page_id") = 0
        when 'description_comment' then num_nonnulls("task_id", "attachment_id", "page_id") > 0 and num_nonnulls("conversation_id", "agent_id", "inbox_item_id") = 0
        else false end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "message_thread_client_key" ON "message" ("thread_id","client_key") WHERE "client_key" is not null and "inbox_item_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "message_inbox_item_client_key" ON "message" ("inbox_item_id","client_key") WHERE "client_key" is not null and "inbox_item_id" is not null;--> statement-breakpoint
CREATE INDEX "message_inbox_item_created" ON "message" ("inbox_item_id","created_at") WHERE "inbox_item_id" is not null;--> statement-breakpoint
CREATE INDEX "message_chat" ON "message" ("chat_id") WHERE "chat_id" is not null;--> statement-breakpoint
CREATE INDEX "message_thread_revision" ON "message" ("thread_id","revision") WHERE "revision" is not null;--> statement-breakpoint
CREATE INDEX "message_awaiting_line" ON "message" ("thread_id","seq") WHERE ("role" = 'user' and "turn_id" is null) and "placed_at" is not null;--> statement-breakpoint
CREATE INDEX "message_turn" ON "message" ("turn_id") WHERE "turn_id" is not null;--> statement-breakpoint
CREATE INDEX "message_awaits_turn" ON "message" ("awaits_turn_id") WHERE "awaits_turn_id" is not null;--> statement-breakpoint
CREATE INDEX "message_author_agent" ON "message" ("author_agent_id") WHERE "author_agent_id" is not null;--> statement-breakpoint
CREATE INDEX "message_author_automation" ON "message" ("author_automation_id") WHERE "author_automation_id" is not null;--> statement-breakpoint
CREATE INDEX "message_author_user" ON "message" ("author_user_id") WHERE "author_user_id" is not null;--> statement-breakpoint
CREATE INDEX "message_addressee_user" ON "message" ("addressee_user_id") WHERE "addressee_user_id" is not null;--> statement-breakpoint
CREATE INDEX "message_asked_agent" ON "message" ("asked_agent_id") WHERE "asked_agent_id" is not null;--> statement-breakpoint
CREATE INDEX "message_pinned" ON "message" ("thread_id","pinned_at" DESC NULLS LAST) WHERE "pinned_at" is not null;--> statement-breakpoint
CREATE INDEX "message_pinned_by_user" ON "message" ("pinned_by_user_id") WHERE "pinned_by_user_id" is not null;--> statement-breakpoint
CREATE INDEX "message_pinned_by_agent" ON "message" ("pinned_by_agent_id") WHERE "pinned_by_agent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "thread_conversation" ON "thread" ("conversation_id") WHERE "conversation_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "thread_agent_chat" ON "thread" ("agent_id") WHERE "agent_id" is not null and "parent_message_id" is null;--> statement-breakpoint
CREATE INDEX "thread_agent" ON "thread" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "thread_parent_message" ON "thread" ("parent_message_id") WHERE "parent_message_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "thread_inbox_item" ON "thread" ("inbox_item_id") WHERE "inbox_item_id" is not null;--> statement-breakpoint
CREATE INDEX "thread_task_created" ON "thread" ("task_id","created_at") WHERE "task_id" is not null;--> statement-breakpoint
CREATE INDEX "thread_attachment_created" ON "thread" ("attachment_id","created_at") WHERE "attachment_id" is not null;--> statement-breakpoint
CREATE INDEX "thread_page_created" ON "thread" ("page_id","created_at") WHERE "page_id" is not null;--> statement-breakpoint
CREATE INDEX "thread_organization" ON "thread" ("organization_id") WHERE "organization_id" is not null;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_thread_id_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "thread"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_inbox_item_id_inbox_item_id_fkey" FOREIGN KEY ("inbox_item_id") REFERENCES "inbox_item"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_author_user_id_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_author_agent_id_agent_id_fkey" FOREIGN KEY ("author_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_author_automation_id_automation_id_fkey" FOREIGN KEY ("author_automation_id") REFERENCES "automation"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_addressee_user_id_user_id_fkey" FOREIGN KEY ("addressee_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_asked_agent_id_agent_id_fkey" FOREIGN KEY ("asked_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_turn_id_turns_id_fkey" FOREIGN KEY ("turn_id") REFERENCES "turns"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_awaits_turn_id_turns_id_fkey" FOREIGN KEY ("awaits_turn_id") REFERENCES "turns"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_pinned_by_user_id_user_id_fkey" FOREIGN KEY ("pinned_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_pinned_by_agent_id_agent_id_fkey" FOREIGN KEY ("pinned_by_agent_id") REFERENCES "agent"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_conversation_id_conversations_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_parent_message_id_message_id_fkey" FOREIGN KEY ("parent_message_id") REFERENCES "message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_inbox_item_id_inbox_item_id_fkey" FOREIGN KEY ("inbox_item_id") REFERENCES "inbox_item"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_attachment_id_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "attachment"("id") ON DELETE CASCADE;
