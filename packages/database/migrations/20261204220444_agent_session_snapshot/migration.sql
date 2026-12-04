ALTER TABLE "agent_session_sandbox" ADD COLUMN "snapshot_id" text;--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" ADD COLUMN "snapshot_at" timestamp with time zone;