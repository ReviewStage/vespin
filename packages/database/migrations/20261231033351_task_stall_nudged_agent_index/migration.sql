-- vespin:online
CREATE INDEX CONCURRENTLY IF NOT EXISTS "task_stall_nudged_agent" ON "task_stall" ("nudged_agent_id");
