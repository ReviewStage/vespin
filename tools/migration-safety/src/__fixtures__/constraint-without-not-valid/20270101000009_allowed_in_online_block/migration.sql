-- vespin:online task
DO $$
BEGIN
	IF to_regclass('public.x') IS NULL THEN
		ALTER TABLE "task" ADD CONSTRAINT "x" FOREIGN KEY ("owner_id") REFERENCES "user"("id") NOT VALID;
		ALTER TABLE "task" VALIDATE CONSTRAINT "x";
	END IF;
END
$$;
