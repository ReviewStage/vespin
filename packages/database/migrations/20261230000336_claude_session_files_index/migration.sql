-- Only "claude_session_blob" waits here: its writes stop while the index scans it, and no row holds a
-- conversation yet, so the index is empty and the key has nothing to check.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
CREATE INDEX "claude_session_blob_session_idx" ON "claude_session_blob" ("conversation_id","session_id") WHERE "conversation_id" is not null;--> statement-breakpoint
ALTER TABLE "claude_session_blob" VALIDATE CONSTRAINT "claude_session_blob_conversation_id_conversations_id_fkey";
