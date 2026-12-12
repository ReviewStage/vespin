CREATE TABLE "agent_recording_session" (
	"conversation_id" uuid PRIMARY KEY,
	"machine_id" text,
	"started_at" timestamp with time zone NOT NULL,
	"marks" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachment" ADD COLUMN "marks" jsonb;--> statement-breakpoint
ALTER TABLE "agent_recording_session" ADD CONSTRAINT "agent_recording_session_conversation_id_conversations_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE;