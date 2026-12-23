-- vespin:migration-safety allow volatile-default the table holds one row per workspace
CREATE INDEX "task_owner" ON "task" ("owner_id");
