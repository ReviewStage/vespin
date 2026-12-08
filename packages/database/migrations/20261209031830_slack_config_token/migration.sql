CREATE TABLE "slack_config_token" (
	"organization_id" text,
	"user_id" text,
	"team_id" text NOT NULL,
	"sealed_access_token" text NOT NULL,
	"sealed_refresh_token" text NOT NULL,
	"access_token_expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "slack_config_token_pkey" PRIMARY KEY("organization_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "slack_config_token" ADD CONSTRAINT "slack_config_token_QjsUmPU6ZApJ_fkey" FOREIGN KEY ("organization_id") REFERENCES "slack_installation"("organization_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "slack_config_token" ADD CONSTRAINT "slack_config_token_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;