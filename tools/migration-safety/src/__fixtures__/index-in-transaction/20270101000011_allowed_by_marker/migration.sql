-- vespin:migration-safety allow index-in-transaction the table holds one row per workspace
CREATE INDEX "task_owner" ON "task" ("owner_id");
