-- vespin:online task
-- vespin:migration-safety allow online-not-idempotent fill_task_size only fills rows where size is null
CALL fill_task_size();
