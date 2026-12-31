-- Live traffic uses these three tables, so all are locked at once before any trigger or column changes,
-- under a short lock_timeout, holding nothing between attempts.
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
			LOCK TABLE "member", "organization", "user" IN ACCESS EXCLUSIVE MODE;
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
DROP TRIGGER IF EXISTS "app_sync_update" ON "user";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "user";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "member";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "member";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "organization";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "organization";
--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "preferences" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "settings" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "preferences" jsonb DEFAULT '{}' NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_user"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."email" IS DISTINCT FROM NEW."email" OR OLD."email_verified" IS DISTINCT FROM NEW."email_verified" OR OLD."image" IS DISTINCT FROM NEW."image" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."banned" IS DISTINCT FROM NEW."banned" OR OLD."ban_reason" IS DISTINCT FROM NEW."ban_reason" OR OLD."ban_expires" IS DISTINCT FROM NEW."ban_expires" OR OLD."support_access_until" IS DISTINCT FROM NEW."support_access_until" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "member"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "member"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "member"."user_id" = OLD."id"
			), '[]');
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."email" IS DISTINCT FROM NEW."email" OR OLD."email_verified" IS DISTINCT FROM NEW."email_verified" OR OLD."image" IS DISTINCT FROM NEW."image" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."banned" IS DISTINCT FROM NEW."banned" OR OLD."ban_reason" IS DISTINCT FROM NEW."ban_reason" OR OLD."ban_expires" IS DISTINCT FROM NEW."ban_expires" OR OLD."support_access_until" IS DISTINCT FROM NEW."support_access_until" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "member"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-people', "member"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "member"."user_id" = OLD."id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."email" IS DISTINCT FROM NEW."email" OR OLD."email_verified" IS DISTINCT FROM NEW."email_verified" OR OLD."image" IS DISTINCT FROM NEW."image" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."banned" IS DISTINCT FROM NEW."banned" OR OLD."ban_reason" IS DISTINCT FROM NEW."ban_reason" OR OLD."ban_expires" IS DISTINCT FROM NEW."ban_expires" OR OLD."support_access_until" IS DISTINCT FROM NEW."support_access_until" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "member"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace', "member"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "member"."user_id" = NEW."id"
			), '[]');
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."email" IS DISTINCT FROM NEW."email" OR OLD."email_verified" IS DISTINCT FROM NEW."email_verified" OR OLD."image" IS DISTINCT FROM NEW."image" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."banned" IS DISTINCT FROM NEW."banned" OR OLD."ban_reason" IS DISTINCT FROM NEW."ban_reason" OR OLD."ban_expires" IS DISTINCT FROM NEW."ban_expires" OR OLD."support_access_until" IS DISTINCT FROM NEW."support_access_until" THEN
			sync_topics := sync_topics || coalesce((
				SELECT jsonb_agg("sync_lookup"."topic") FROM "member"
				CROSS JOIN LATERAL (VALUES (jsonb_build_array('workspace-people', "member"."organization_id"::text))) AS "sync_lookup"("topic")
				WHERE "member"."user_id" = NEW."id"
			), '[]');
		END IF;
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'user',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "user" FOR EACH ROW EXECUTE FUNCTION "app_sync_user"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "user" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."email" IS DISTINCT FROM NEW."email" OR OLD."email_verified" IS DISTINCT FROM NEW."email_verified" OR OLD."image" IS DISTINCT FROM NEW."image" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."banned" IS DISTINCT FROM NEW."banned" OR OLD."ban_reason" IS DISTINCT FROM NEW."ban_reason" OR OLD."ban_expires" IS DISTINCT FROM NEW."ban_expires" OR OLD."support_access_until" IS DISTINCT FROM NEW."support_access_until" OR OLD."preferences" IS DISTINCT FROM NEW."preferences") EXECUTE FUNCTION "app_sync_user"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_member"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
	sync_keys jsonb := '[]';
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-people', OLD."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-automations', OLD."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-inbox', OLD."user_id"::text));
		END IF;
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text));
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-people', NEW."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace-automations', NEW."organization_id"::text));
		END IF;
		IF TG_OP <> 'UPDATE' OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" THEN
			sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account-inbox', NEW."user_id"::text));
		END IF;
	END IF;
	IF TG_OP <> 'INSERT' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', OLD."id"));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_keys := sync_keys || jsonb_build_array(jsonb_build_object('id', NEW."id"));
	END IF;
	INSERT INTO "sync_log" ("txid", "table_name", "key", "topics") SELECT
		pg_current_xact_id()::text::bigint, 'member',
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "member" FOR EACH ROW EXECUTE FUNCTION "app_sync_member"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "member" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."preferences" IS DISTINCT FROM NEW."preferences") EXECUTE FUNCTION "app_sync_member"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_organization"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', OLD."id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('workspace', NEW."id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "organization" FOR EACH ROW EXECUTE FUNCTION "app_sync_organization"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "organization" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."name" IS DISTINCT FROM NEW."name" OR OLD."slug" IS DISTINCT FROM NEW."slug" OR OLD."logo" IS DISTINCT FROM NEW."logo" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."metadata" IS DISTINCT FROM NEW."metadata" OR OLD."settings" IS DISTINCT FROM NEW."settings") EXECUTE FUNCTION "app_sync_organization"();
--> statement-breakpoint
SET LOCAL statement_timeout TO DEFAULT;
