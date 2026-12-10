CREATE TABLE "slack_manager_app" (
	"agent_id" uuid PRIMARY KEY,
	"organization_id" text NOT NULL,
	"team_id" text NOT NULL,
	"app_id" text NOT NULL,
	"client_id" text NOT NULL,
	"sealed_client_secret" text NOT NULL,
	"sealed_signing_secret" text NOT NULL,
	"sealed_bot_token" text,
	"bot_user_id" text,
	"bot_id" text,
	"bot_scopes" text[],
	"state" text NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "slack_manager_app_state" CHECK ("state" in ('created', 'installed')),
	CONSTRAINT "slack_manager_app_install_whole" CHECK (num_nonnulls("sealed_bot_token", "bot_user_id", "bot_id", "bot_scopes") = case when "state" = 'installed' then 4 else 0 end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "slack_manager_app_app_id" ON "slack_manager_app" ("app_id");--> statement-breakpoint
CREATE INDEX "slack_manager_app_organization" ON "slack_manager_app" ("organization_id");--> statement-breakpoint
ALTER TABLE "slack_manager_app" ADD CONSTRAINT "slack_manager_app_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "slack_manager_app" ADD CONSTRAINT "slack_manager_app_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "slack_manager_app" ADD CONSTRAINT "slack_manager_app_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;