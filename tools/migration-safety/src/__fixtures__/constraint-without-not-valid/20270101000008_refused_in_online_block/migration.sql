-- vespin:online task
DO $$
BEGIN
	IF to_regclass('public.x') IS NULL THEN
		ALTER TABLE "task" ADD CONSTRAINT "x" FOREIGN KEY ("owner_id") REFERENCES "user"("id");
	END IF;
END
$$;
