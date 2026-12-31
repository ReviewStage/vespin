-- "workspace_id" becomes "organization_id" over two deployments. The previous release keeps serving while this runs and
-- names only "workspace_id", and this one names only "organization_id", so "mirror_workspace_id" fills whichever a write
-- left out. BEFORE triggers run in name order, and it has to run ahead of "page_from_version", which reads
-- "workspace_id". The next migration fills the rows already here and validates both constraints.
SET LOCAL statement_timeout = '150s';
--> statement-breakpoint
DO $$
DECLARE
	attempt int := 0;
	deadline timestamptz := clock_timestamp() + interval '2 minutes';
BEGIN
	LOOP
		attempt := attempt + 1;
		BEGIN
			PERFORM set_config('lock_timeout', least(100 * attempt, 500) || 'ms', true);
			LOCK TABLE "organization" IN SHARE ROW EXCLUSIVE MODE;
			LOCK TABLE "task_page_version" IN ACCESS EXCLUSIVE MODE;
			RETURN;
		EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
			IF clock_timestamp() > deadline THEN
				RAISE;
			END IF;
		END;
		PERFORM pg_sleep(least(0.2 * attempt, 3) * (0.5 + random()));
	END LOOP;
END
$$;
--> statement-breakpoint
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
SET LOCAL statement_timeout = '30s';
--> statement-breakpoint
ALTER TABLE "task_page_version" ADD COLUMN "organization_id" text;--> statement-breakpoint
CREATE FUNCTION "mirror_workspace_id"() RETURNS trigger LANGUAGE plpgsql AS $mirror_workspace_id$
BEGIN
	IF TG_OP = 'UPDATE' AND NEW."workspace_id" IS DISTINCT FROM OLD."workspace_id" THEN
		NEW."organization_id" := NEW."workspace_id";
	ELSE
		NEW."organization_id" := coalesce(NEW."organization_id", NEW."workspace_id");
		NEW."workspace_id" := NEW."organization_id";
	END IF;
	RETURN NEW;
END
$mirror_workspace_id$;
--> statement-breakpoint
CREATE TRIGGER "mirror_workspace_id" BEFORE INSERT OR UPDATE ON "task_page_version" FOR EACH ROW
	EXECUTE FUNCTION "mirror_workspace_id"();
--> statement-breakpoint
ALTER TABLE "task_page_version" ADD CONSTRAINT "task_page_version_organization_id_not_null" NOT NULL "organization_id" NOT VALID;--> statement-breakpoint
ALTER TABLE "task_page_version" ADD CONSTRAINT "task_page_version_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE NOT VALID;
