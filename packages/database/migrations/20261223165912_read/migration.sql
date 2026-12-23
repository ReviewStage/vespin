CREATE TABLE "read" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"agent_id" uuid,
	"task_id" uuid,
	"inbox_item_id" uuid,
	"thread_root_message_id" uuid,
	"comment_thread_id" uuid,
	"read_through" timestamp with time zone,
	"marked_unread" boolean DEFAULT false NOT NULL,
	"done_through" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "read_subject" CHECK (num_nonnulls("agent_id", "task_id", "inbox_item_id", "comment_thread_id") = 1),
	CONSTRAINT "read_thread_agent" CHECK ("thread_root_message_id" is null or "agent_id" is not null),
	CONSTRAINT "read_done" CHECK ("done_through" is null or "thread_root_message_id" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "read_user_agent" ON "read" ("user_id","agent_id") WHERE "agent_id" is not null and "thread_root_message_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "read_user_task" ON "read" ("user_id","task_id") WHERE "task_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "read_user_inbox_item" ON "read" ("user_id","inbox_item_id") WHERE "inbox_item_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "read_user_thread" ON "read" ("user_id","thread_root_message_id") WHERE "thread_root_message_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "read_user_comment_thread" ON "read" ("user_id","comment_thread_id") WHERE "comment_thread_id" is not null;--> statement-breakpoint
CREATE INDEX "read_user" ON "read" ("user_id");--> statement-breakpoint
CREATE INDEX "read_agent" ON "read" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE INDEX "read_task" ON "read" ("task_id") WHERE "task_id" is not null;--> statement-breakpoint
CREATE INDEX "read_inbox_item" ON "read" ("inbox_item_id") WHERE "inbox_item_id" is not null;--> statement-breakpoint
CREATE INDEX "read_thread" ON "read" ("thread_root_message_id") WHERE "thread_root_message_id" is not null;--> statement-breakpoint
CREATE INDEX "read_comment_thread" ON "read" ("comment_thread_id") WHERE "comment_thread_id" is not null;--> statement-breakpoint
ALTER TABLE "read" ADD CONSTRAINT "read_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "read" ADD CONSTRAINT "read_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "read" ADD CONSTRAINT "read_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "read" ADD CONSTRAINT "read_inbox_item_id_inbox_item_id_fkey" FOREIGN KEY ("inbox_item_id") REFERENCES "inbox_item"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "read" ADD CONSTRAINT "read_thread_root_message_id_inbox_message_id_fkey" FOREIGN KEY ("thread_root_message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "read" ADD CONSTRAINT "read_comment_thread_id_description_comment_thread_id_fkey" FOREIGN KEY ("comment_thread_id") REFERENCES "description_comment_thread"("id") ON DELETE CASCADE;