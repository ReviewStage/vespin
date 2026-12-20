ALTER TABLE "slack_chat_message" ADD COLUMN "as_member" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "slack_member" ADD COLUMN "sealed_user_token" text;--> statement-breakpoint
ALTER TABLE "slack_member" ADD COLUMN "user_scopes" text[];--> statement-breakpoint
CREATE INDEX "slack_chat_message_place" ON "slack_chat_message" ("organization_id","channel_id","ts");--> statement-breakpoint
ALTER TABLE "slack_member" ADD CONSTRAINT "slack_member_user_token_whole" CHECK (num_nonnulls("sealed_user_token", "user_scopes") in (0, 2) and ("sealed_user_token" is null or "slack_user_id" is not null));