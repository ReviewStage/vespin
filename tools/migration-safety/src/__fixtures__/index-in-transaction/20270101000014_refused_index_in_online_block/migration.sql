-- vespin:online task
DO $$
BEGIN
	IF to_regclass('public.x') IS NULL THEN
		CREATE INDEX "x" ON "task" ("owner_id");
	END IF;
END
$$;
