CREATE INDEX IF NOT EXISTS "task_assignee_id" ON "task" ("assignee_id") WHERE "assignee_id" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "task_creator_agent_id" ON "task" ("creator_agent_id") WHERE "creator_agent_id" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "task_manager_agent_id" ON "task" ("manager_agent_id") WHERE "manager_agent_id" is not null;