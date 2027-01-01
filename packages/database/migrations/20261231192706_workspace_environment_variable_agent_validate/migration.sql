-- A validation takes SHARE UPDATE EXCLUSIVE here and ROW SHARE on "agent", so reads and writes of both go on.
-- No row holds an agent yet, so none can fail.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
ALTER TABLE "workspace_environment_variable" VALIDATE CONSTRAINT "workspace_environment_variable_agent_id_agent_id_fkey";
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
