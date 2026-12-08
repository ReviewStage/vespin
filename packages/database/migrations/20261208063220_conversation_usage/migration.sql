CREATE TABLE "conversation_usage" (
	"conversation_id" uuid PRIMARY KEY,
	"user_id" text NOT NULL,
	"turns" integer NOT NULL,
	"input_tokens" double precision NOT NULL,
	"output_tokens" double precision NOT NULL,
	"cached_input_tokens" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversation_usage_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"conversation_id" uuid NOT NULL,
	"model" text,
	"input_tokens" double precision NOT NULL,
	"output_tokens" double precision NOT NULL,
	"cached_input_tokens" double precision NOT NULL,
	"cache_write_tokens" double precision NOT NULL,
	CONSTRAINT "conversation_usage_models_conversation_model" UNIQUE NULLS NOT DISTINCT("conversation_id","model")
);
--> statement-breakpoint
CREATE INDEX "conversation_usage_user" ON "conversation_usage" ("user_id");--> statement-breakpoint
ALTER TABLE "conversation_usage" ADD CONSTRAINT "conversation_usage_conversation_id_conversations_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "conversation_usage" ADD CONSTRAINT "conversation_usage_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "conversation_usage_models" ADD CONSTRAINT "conversation_usage_models_Ct6TPzsYnfvw_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation_usage"("conversation_id") ON DELETE CASCADE;