ALTER TABLE "slack_chat_message" DROP COLUMN IF EXISTS "manager_app";--> statement-breakpoint
ALTER TABLE "slack_heard_message" DROP COLUMN IF EXISTS "manager_app";
