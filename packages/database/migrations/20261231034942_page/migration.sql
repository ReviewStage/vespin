-- `page` is the row a page's versions and comment threads share. The previous release keeps serving while this runs, and
-- writes versions without a `page` row, so "page_from_version" writes it for them, and moves it with a moved version; it
-- is dropped once no such release serves. The table locks are taken first, under a short lock_timeout, letting them go
-- and backing off holding none between attempts, and are held through the backfill so that no version is missed.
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
			LOCK TABLE "organization", "task", "task_page_version", "description_comment_thread" IN SHARE ROW EXCLUSIVE MODE;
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
CREATE TABLE "page" (
	"id" uuid PRIMARY KEY,
	"organization_id" text NOT NULL,
	"task_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "page_organization" ON "page" ("organization_id");--> statement-breakpoint
CREATE INDEX "page_task" ON "page" ("task_id");--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "page" ADD CONSTRAINT "page_task_id_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "task"("id") ON DELETE CASCADE;--> statement-breakpoint
INSERT INTO "page" ("id", "organization_id", "task_id", "created_at")
SELECT DISTINCT ON ("page_id") "page_id", "workspace_id", "task_id", "at"
FROM "task_page_version"
ORDER BY "page_id", "version";
--> statement-breakpoint
-- Deleting a private Manager deleted its pages' versions and left their comment threads, which nothing can open.
DELETE FROM "description_comment_thread"
WHERE "page_id" IS NOT NULL
	AND NOT EXISTS (SELECT 1 FROM "page" WHERE "page"."id" = "description_comment_thread"."page_id");
--> statement-breakpoint
CREATE FUNCTION "page_from_version"() RETURNS trigger LANGUAGE plpgsql AS $page_from_version$
BEGIN
	INSERT INTO "page" ("id", "organization_id", "task_id", "created_at")
	VALUES (NEW."page_id", NEW."workspace_id", NEW."task_id", NEW."at")
	ON CONFLICT ("id") DO UPDATE SET "organization_id" = EXCLUDED."organization_id"
	WHERE "page"."organization_id" <> EXCLUDED."organization_id";
	RETURN NEW;
END
$page_from_version$;
--> statement-breakpoint
CREATE TRIGGER "page_from_version" BEFORE INSERT OR UPDATE OF "workspace_id" ON "task_page_version" FOR EACH ROW
	EXECUTE FUNCTION "page_from_version"();
--> statement-breakpoint
ALTER TABLE "task_page_version" ADD CONSTRAINT "task_page_version_page_id_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "page"("id") ON DELETE CASCADE NOT VALID;--> statement-breakpoint
ALTER TABLE "description_comment_thread" ADD CONSTRAINT "description_comment_thread_page_id_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "page"("id") ON DELETE CASCADE NOT VALID;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "agent_private_work_deleted"() RETURNS trigger LANGUAGE plpgsql AS $agent_private_work_deleted$
BEGIN
	IF EXISTS (SELECT 1 FROM "manager_everyone" WHERE "agent_id" = OLD."id") THEN
		RETURN OLD;
	END IF;
	DELETE FROM "page" WHERE "id" IN (
		SELECT "page_id" FROM "task_page_version" WHERE "agent_id" = OLD."id" AND "task_id" IS NULL
	);
	DELETE FROM "automation" WHERE "target_agent_id" = OLD."id" AND "id" IS DISTINCT FROM OLD."automation_id";
	RETURN OLD;
END
$agent_private_work_deleted$;
