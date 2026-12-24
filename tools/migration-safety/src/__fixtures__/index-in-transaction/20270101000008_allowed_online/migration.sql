-- vespin:online task
CREATE INDEX CONCURRENTLY IF NOT EXISTS "task_owner" ON "task" ("owner_id");
