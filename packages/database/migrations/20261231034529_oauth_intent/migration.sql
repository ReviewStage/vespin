CREATE TABLE "oauth_intent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"flow" text NOT NULL,
	"state_hash" text CONSTRAINT "oauth_intent_state_hash" UNIQUE,
	"user_id" text NOT NULL,
	"organization_id" text,
	"provider" text,
	"installation_id" bigint,
	"sealed_codes" text,
	"sandbox_name" text,
	"command_id" text,
	"code_sent_at" timestamp with time zone,
	"adds" boolean DEFAULT false NOT NULL,
	"replaces_key_id" text,
	"outcome" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "oauth_intent_flow" CHECK ("flow" in ('github_connect', 'github_install', 'integration_install', 'chatgpt_device', 'gemini_plan')),
	CONSTRAINT "oauth_intent_state" CHECK (("state_hash" is not null) = ("flow" in ('github_connect', 'github_install', 'integration_install'))),
	CONSTRAINT "oauth_intent_organization" CHECK (("organization_id" is null) = ("flow" = 'github_connect')),
	CONSTRAINT "oauth_intent_provider" CHECK (("provider" is not null) = ("flow" = 'integration_install')),
	CONSTRAINT "oauth_intent_sandbox" CHECK (("sandbox_name" is not null) = ("flow" = 'gemini_plan'))
);
--> statement-breakpoint
CREATE INDEX "oauth_intent_user" ON "oauth_intent" ("user_id");--> statement-breakpoint
CREATE INDEX "oauth_intent_expires" ON "oauth_intent" ("expires_at");--> statement-breakpoint
ALTER TABLE "oauth_intent" ADD CONSTRAINT "oauth_intent_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "oauth_intent" ADD CONSTRAINT "oauth_intent_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "oauth_intent" ADD CONSTRAINT "oauth_intent_replaces_key_id_account_provider_key_id_fkey" FOREIGN KEY ("replaces_key_id") REFERENCES "account_provider_key"("id") ON DELETE SET NULL;