ALTER TABLE "claude_session_blob" ADD COLUMN "conversation_id" uuid;--> statement-breakpoint
ALTER TABLE "claude_session_blob" ADD COLUMN "project_key" text;--> statement-breakpoint
ALTER TABLE "claude_session_blob" ADD COLUMN "session_id" text;--> statement-breakpoint
ALTER TABLE "claude_session_blob" ADD COLUMN "subpath" text;--> statement-breakpoint
CREATE INDEX "claude_session_blob_session_idx" ON "claude_session_blob" ("conversation_id","session_id");--> statement-breakpoint
ALTER TABLE "claude_session_blob" ADD CONSTRAINT "claude_session_blob_conversation_id_conversations_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE SET NULL;