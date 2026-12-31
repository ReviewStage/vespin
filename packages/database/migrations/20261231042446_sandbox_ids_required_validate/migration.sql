-- no-transaction
ALTER TABLE "agent_sandbox" VALIDATE CONSTRAINT "agent_sandbox_sandbox_id_not_null";
--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" VALIDATE CONSTRAINT "agent_session_sandbox_sandbox_id_not_null";
--> statement-breakpoint
ALTER TABLE "host_sandbox" VALIDATE CONSTRAINT "host_sandbox_sandbox_id_not_null";
