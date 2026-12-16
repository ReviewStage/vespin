CREATE TABLE "message_quote" (
	"holder_agent_id" uuid,
	"holder_message_id" text,
	"agent_id" uuid,
	"message_id" text,
	"preview" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "message_quote_pkey" PRIMARY KEY("holder_agent_id","holder_message_id","agent_id","message_id")
);
--> statement-breakpoint
ALTER TABLE "message_quote" ADD CONSTRAINT "message_quote_holder_agent_id_agent_id_fkey" FOREIGN KEY ("holder_agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;