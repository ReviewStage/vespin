-- vespin:online task
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_owner_fk') THEN
		ALTER TABLE "task" ADD CONSTRAINT "task_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;
	END IF;
END
$$;
