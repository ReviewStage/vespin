DROP TRIGGER IF EXISTS "app_sync_update" ON "slack_channel_repository";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "slack_channel_repository";
--> statement-breakpoint
ALTER TABLE "slack_channel_repository" ADD COLUMN "manager_id" uuid;--> statement-breakpoint
ALTER TABLE "slack_channel_repository" ALTER COLUMN "repository" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "slack_channel_repository_manager_id" ON "slack_channel_repository" ("manager_id");--> statement-breakpoint
ALTER TABLE "slack_channel_repository" ADD CONSTRAINT "slack_channel_repository_manager_id_agent_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "agent"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "slack_channel_repository" ADD CONSTRAINT "slack_channel_repository_one_answerer" CHECK (num_nonnulls("repository", "manager_id") = 1);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_slack_channel_repository"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-integrations', OLD."organization_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-integrations', NEW."organization_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "slack_channel_repository" FOR EACH ROW EXECUTE FUNCTION "app_sync_slack_channel_repository"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "slack_channel_repository" FOR EACH ROW WHEN (OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."channel_id" IS DISTINCT FROM NEW."channel_id" OR OLD."repository" IS DISTINCT FROM NEW."repository" OR OLD."manager_id" IS DISTINCT FROM NEW."manager_id" OR OLD."updated_at" IS DISTINCT FROM NEW."updated_at") EXECUTE FUNCTION "app_sync_slack_channel_repository"();
