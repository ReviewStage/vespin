DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_repository";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_repository";
--> statement-breakpoint
ALTER TABLE "workspace_repository" ADD COLUMN "app_unchecked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspace_repository" ADD COLUMN "setup_updated_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "workspace_repository_organization_token" ON "workspace_repository" ("organization_id") WHERE "token_added_at" is not null;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_workspace_repository"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "workspace_repository" FOR EACH ROW EXECUTE FUNCTION "app_sync_workspace_repository"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "workspace_repository" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."github_repository_id" IS DISTINCT FROM NEW."github_repository_id" OR OLD."setup_script" IS DISTINCT FROM NEW."setup_script" OR OLD."setup_updated_at" IS DISTINCT FROM NEW."setup_updated_at") EXECUTE FUNCTION "app_sync_workspace_repository"();
