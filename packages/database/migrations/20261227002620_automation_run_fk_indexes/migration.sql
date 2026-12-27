CREATE INDEX IF NOT EXISTS "automation_run_agent_id" ON "automation_run" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "automation_run_claimed_agent_id" ON "automation_run" ("claimed_agent_id") WHERE "claimed_agent_id" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "automation_run_user_id" ON "automation_run" ("user_id");