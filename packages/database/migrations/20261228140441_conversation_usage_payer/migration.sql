CREATE TABLE "conversation_usage_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"conversation_id" uuid NOT NULL,
	"model" text,
	"payer" text,
	"input_tokens" double precision NOT NULL,
	"output_tokens" double precision NOT NULL,
	"cached_input_tokens" double precision NOT NULL,
	"cache_write_tokens" double precision NOT NULL,
	CONSTRAINT "conversation_usage_shares_conversation_model_payer" UNIQUE NULLS NOT DISTINCT("conversation_id","model","payer")
);
--> statement-breakpoint
ALTER TABLE "conversation_usage" ADD COLUMN "attributed_turns" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_usage_shares" ADD CONSTRAINT "conversation_usage_shares_iuJNavmJU40U_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversation_usage"("conversation_id") ON DELETE CASCADE;