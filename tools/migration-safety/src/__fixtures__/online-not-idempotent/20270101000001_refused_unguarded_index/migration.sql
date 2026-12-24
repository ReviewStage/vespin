-- vespin:online task
CREATE INDEX CONCURRENTLY "task_owner" ON "task" ("owner_id");
