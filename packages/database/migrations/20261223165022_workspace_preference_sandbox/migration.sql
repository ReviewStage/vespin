DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_preference";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_preference";
--> statement-breakpoint
ALTER TABLE "workspace_preference" ADD COLUMN "sandbox_vcpus" integer;--> statement-breakpoint
ALTER TABLE "workspace_preference" ADD COLUMN "install_script" text;--> statement-breakpoint
ALTER TABLE "workspace_preference" ADD COLUMN "install_script_saved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspace_preference" ADD CONSTRAINT "workspace_preference_sandbox_vcpus" CHECK ("sandbox_vcpus" in (2, 4, 8)) NOT VALID;--> statement-breakpoint
ALTER TABLE "workspace_preference" VALIDATE CONSTRAINT "workspace_preference_sandbox_vcpus";--> statement-breakpoint
INSERT INTO "workspace_preference" ("organization_id", "sandbox_vcpus", "install_script", "install_script_saved_at", "updated_at")
SELECT "organization_id", s."vcpus", i."script", i."updated_at", greatest(s."updated_at", i."updated_at")
FROM "workspace_sandbox_size" s
FULL JOIN "workspace_install_script" i USING ("organization_id")
ON CONFLICT ("organization_id") DO UPDATE SET
	"sandbox_vcpus" = excluded."sandbox_vcpus",
	"install_script" = excluded."install_script",
	"install_script_saved_at" = excluded."install_script_saved_at",
	"updated_at" = greatest("workspace_preference"."updated_at", excluded."updated_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_workspace_preference"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."organization_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."organization_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('organization_id', OLD."organization_id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('organization_id', NEW."organization_id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'workspace_preference',
		(SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_keys)),
		coalesce((SELECT jsonb_agg(DISTINCT "value") FROM jsonb_array_elements(sync_topics) WHERE "value" ->> 1 IS NOT NULL), '[]');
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "workspace_preference" FOR EACH ROW EXECUTE FUNCTION "app_sync_workspace_preference"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "workspace_preference" FOR EACH ROW WHEN (OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."pull_request_footer" IS DISTINCT FROM NEW."pull_request_footer" OR OLD."persistent_reasoning" IS DISTINCT FROM NEW."persistent_reasoning" OR OLD."sandbox_vcpus" IS DISTINCT FROM NEW."sandbox_vcpus" OR OLD."install_script" IS DISTINCT FROM NEW."install_script" OR OLD."install_script_saved_at" IS DISTINCT FROM NEW."install_script_saved_at" OR OLD."changed_by" IS DISTINCT FROM NEW."changed_by" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_workspace_preference"();
