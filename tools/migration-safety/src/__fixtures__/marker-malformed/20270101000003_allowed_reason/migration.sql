-- vespin:migration-safety allow index-in-transaction the table is empty
CREATE INDEX "task_owner" ON "task" ("owner_id");
