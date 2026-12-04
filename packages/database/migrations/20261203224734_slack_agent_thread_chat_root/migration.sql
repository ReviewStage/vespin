ALTER TABLE "slack_agent_thread" ADD COLUMN "chat_root" text;--> statement-breakpoint
ALTER TABLE "slack_agent_thread" ADD COLUMN "chat_root_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "slack_agent_thread_chat_root" ON "slack_agent_thread" ("agent_id","chat_root") WHERE "chat_root" is not null;