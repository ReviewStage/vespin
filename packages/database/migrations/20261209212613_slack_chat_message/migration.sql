CREATE TABLE "slack_chat_message" (
	"agent_id" uuid,
	"chat_id" text,
	"organization_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"ts" text NOT NULL,
	"manager_app" boolean NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "slack_chat_message_pkey" PRIMARY KEY("agent_id","chat_id")
);
--> statement-breakpoint
ALTER TABLE "slack_chat_message" ADD CONSTRAINT "slack_chat_message_PgbIwOiNv8nz_fkey" FOREIGN KEY ("organization_id") REFERENCES "slack_installation"("organization_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "slack_chat_message" ADD CONSTRAINT "slack_chat_message_chat" FOREIGN KEY ("agent_id","chat_id") REFERENCES "inbox_message"("agent_id","chat_id") ON DELETE CASCADE;