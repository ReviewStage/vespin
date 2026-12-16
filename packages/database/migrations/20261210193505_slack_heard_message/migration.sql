CREATE TABLE "slack_heard_message" (
	"organization_id" text,
	"channel_id" text,
	"ts" text,
	"agent_id" uuid,
	"user_id" text NOT NULL,
	"chat_id" text,
	"manager_app" boolean NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "slack_heard_message_pkey" PRIMARY KEY("organization_id","channel_id","ts","agent_id")
);
--> statement-breakpoint
CREATE INDEX "slack_heard_message_agent_id" ON "slack_heard_message" ("agent_id");--> statement-breakpoint
ALTER TABLE "slack_heard_message" ADD CONSTRAINT "slack_heard_message_OMKtcrpxfc97_fkey" FOREIGN KEY ("organization_id") REFERENCES "slack_installation"("organization_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "slack_heard_message" ADD CONSTRAINT "slack_heard_message_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "slack_heard_message" ADD CONSTRAINT "slack_heard_message_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;