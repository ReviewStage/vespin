-- vespin:migration-safety allow index-in-transaction
CREATE INDEX "task_owner" ON "task" ("owner_id");
