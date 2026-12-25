DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_repository_run_action";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_repository_run_action";
--> statement-breakpoint
CREATE TABLE "workspace_repository" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organization_id" text NOT NULL,
	"github_repository_id" bigint NOT NULL,
	"token_added_by_user_id" text,
	"token_added_at" timestamp with time zone,
	"app_checked_by_user_id" text,
	"app_checked_at" timestamp with time zone,
	"setup_script" text,
	"archive_script" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_repository_organization_github_repository" UNIQUE("organization_id","github_repository_id"),
	CONSTRAINT "workspace_repository_token_added" CHECK ("token_added_by_user_id" is null or "token_added_at" is not null),
	CONSTRAINT "workspace_repository_app_checked" CHECK ("app_checked_by_user_id" is null or "app_checked_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "github_installation" ADD COLUMN "app_checks_carried_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspace_repository_run_action" ADD COLUMN "workspace_repository_id" uuid;--> statement-breakpoint
CREATE INDEX "workspace_repository_github_repository" ON "workspace_repository" ("github_repository_id");--> statement-breakpoint
CREATE INDEX "workspace_repository_token_added_by" ON "workspace_repository" ("token_added_by_user_id");--> statement-breakpoint
CREATE INDEX "workspace_repository_app_checked_by" ON "workspace_repository" ("app_checked_by_user_id");--> statement-breakpoint
CREATE INDEX "workspace_repository_run_action_workspace_repository_position" ON "workspace_repository_run_action" ("workspace_repository_id","position");--> statement-breakpoint
ALTER TABLE "workspace_repository" ADD CONSTRAINT "workspace_repository_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "workspace_repository" ADD CONSTRAINT "workspace_repository_8LOSR0DzlQkG_fkey" FOREIGN KEY ("github_repository_id") REFERENCES "github_repository"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "workspace_repository" ADD CONSTRAINT "workspace_repository_token_added_by_user_id_user_id_fkey" FOREIGN KEY ("token_added_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "workspace_repository" ADD CONSTRAINT "workspace_repository_app_checked_by_user_id_user_id_fkey" FOREIGN KEY ("app_checked_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "workspace_repository_run_action" ADD CONSTRAINT "workspace_repository_run_action_ub78g5Mlq3MH_fkey" FOREIGN KEY ("workspace_repository_id") REFERENCES "workspace_repository"("id") ON DELETE CASCADE;
--> statement-breakpoint
WITH "fact" AS (
	SELECT "organization_id", lower("repository") AS "name", "added_by_user_id" AS "token_by", "added_at" AS "token_at", NULL::text AS "setup", NULL::text AS "archive" FROM "workspace_token_repository"
	UNION ALL
	SELECT "organization_id", lower("repository"), NULL, NULL, CASE WHEN "kind" = 'setup' THEN "script" END, CASE WHEN "kind" = 'archive' THEN "script" END FROM "workspace_repository_setup"
	UNION ALL
	SELECT "organization_id", lower("repository"), NULL, NULL, NULL, NULL FROM "workspace_repository_run_action"
)
INSERT INTO "workspace_repository" ("organization_id", "github_repository_id", "token_added_by_user_id", "token_added_at", "setup_script", "archive_script")
SELECT "fact"."organization_id", "named"."id", max("token_by"), max("token_at"), max("setup"), max("archive")
FROM "fact" JOIN "github_repository" "named" ON lower("named"."full_name") = "fact"."name"
GROUP BY "fact"."organization_id", "named"."id";
--> statement-breakpoint
WITH "home" AS (
	SELECT "workspace_repository"."id", "organization_id", lower("full_name") AS "name" FROM "workspace_repository"
	JOIN "github_repository" ON "github_repository"."id" = "github_repository_id"
)
UPDATE "workspace_repository_run_action" "action" SET "workspace_repository_id" = "home"."id"
FROM "home" WHERE "home"."name" = lower("action"."repository") AND "home"."organization_id" = "action"."organization_id";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_workspace_repository_run_action"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."organization_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."organization_id"::text));
	END IF;
	FOR sync_topic IN
		SELECT DISTINCT "value" FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL ORDER BY "value"
	LOOP
		IF sync_batch <> '' AND octet_length('{"t":[' || sync_batch || ',' || sync_topic::text || '],"x":"' || sync_txid || '"}') >= 8000 THEN
			PERFORM pg_notify('app_sync', '{"t":[' || sync_batch || '],"x":"' || sync_txid || '"}');
			sync_batch := '';
		END IF;
		sync_batch := CASE WHEN sync_batch = '' THEN sync_topic::text ELSE sync_batch || ',' || sync_topic::text END;
	END LOOP;
	IF sync_batch <> '' THEN
		PERFORM pg_notify('app_sync', '{"t":[' || sync_batch || '],"x":"' || sync_txid || '"}');
	END IF;
	RETURN NULL;
END
$app_sync$;
--> statement-breakpoint
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "workspace_repository_run_action" FOR EACH ROW EXECUTE FUNCTION "app_sync_workspace_repository_run_action"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "workspace_repository_run_action" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."workspace_repository_id" IS DISTINCT FROM NEW."workspace_repository_id" OR OLD."position" IS DISTINCT FROM NEW."position" OR OLD."label" IS DISTINCT FROM NEW."label" OR OLD."command" IS DISTINCT FROM NEW."command" OR OLD."icon" IS DISTINCT FROM NEW."icon" OR OLD."is_default" IS DISTINCT FROM NEW."is_default" OR OLD."available_in" IS DISTINCT FROM NEW."available_in" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_workspace_repository_run_action"();
