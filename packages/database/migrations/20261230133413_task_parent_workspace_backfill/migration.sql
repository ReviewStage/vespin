-- backfill: a task moved to another workspace kept its parent, and its sub-tasks kept it as theirs. Each such link is cleared, as a move now does, so a second run writes nothing.
UPDATE "task" SET "parent_task_id" = NULL FROM "task" AS "parent" WHERE "parent"."id" = "task"."parent_task_id" AND "parent"."organization_id" <> "task"."organization_id";
