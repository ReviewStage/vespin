-- "personal_workspace" becomes "organization"."personal_user_id". Nothing declares the table from this release on, but the
-- release before it still reads and writes it while this one migrates, so a trigger copies its inserts over, and the next
-- release's migration drops both (apps/web/server/README.md, "Dropping a column").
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
			LOCK TABLE "organization", "personal_workspace", "user" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "organization";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "organization";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "personal_workspace";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "personal_workspace";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_personal_workspace"();
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "personal_user_id" text;
--> statement-breakpoint
UPDATE "organization" SET "personal_user_id" = "personal_workspace"."user_id"
FROM "personal_workspace"
WHERE "personal_workspace"."organization_id" = "organization"."id" AND "organization"."personal_user_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "organization" DROP CONSTRAINT IF EXISTS "organization_personal_user_id_key";
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_personal_user_id_key" UNIQUE("personal_user_id");
--> statement-breakpoint
ALTER TABLE "organization" DROP CONSTRAINT IF EXISTS "organization_personal_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_personal_user_id_user_id_fkey" FOREIGN KEY ("personal_user_id") REFERENCES "user"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION organization_personal_user_copy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "organization" SET "personal_user_id" = NEW."user_id"
  WHERE "id" = NEW."organization_id" AND "personal_user_id" IS NULL
    AND NOT EXISTS (SELECT 1 FROM "organization" WHERE "personal_user_id" = NEW."user_id");
  RETURN NULL;
EXCEPTION WHEN unique_violation THEN
  -- This release linked another workspace to the account meanwhile, and that one stands.
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER organization_personal_user_copy AFTER INSERT ON "personal_workspace" FOR EACH ROW EXECUTE FUNCTION organization_personal_user_copy();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION home_workspace_of(p_user_id text, p_except text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT m.organization_id
  FROM member m
  JOIN organization o ON o.id = m.organization_id
  WHERE m.user_id = p_user_id AND (p_except IS NULL OR m.organization_id <> p_except)
  ORDER BY
    (SELECT max(a.created_at) FROM agent a WHERE a.organization_id = m.organization_id AND a.user_id = m.user_id) DESC NULLS LAST,
    (o.personal_user_id IS NOT NULL) ASC,
    m.created_at ASC
  LIMIT 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_organization"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."id"::text), jsonb_build_array('account', OLD."personal_user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."id"::text), jsonb_build_array('account', NEW."personal_user_id"::text));
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'organization',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "organization" FOR EACH ROW EXECUTE FUNCTION "app_sync_organization"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "organization" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."slug" IS DISTINCT FROM NEW."slug" OR OLD."logo" IS DISTINCT FROM NEW."logo" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."metadata" IS DISTINCT FROM NEW."metadata" OR OLD."settings" IS DISTINCT FROM NEW."settings" OR OLD."personal_user_id" IS DISTINCT FROM NEW."personal_user_id") EXECUTE FUNCTION "app_sync_organization"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
