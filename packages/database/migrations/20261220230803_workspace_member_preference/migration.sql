DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_member_preference";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_member_preference";
--> statement-breakpoint
CREATE TABLE "workspace_member_preference" (
	"organization_id" text,
	"user_id" text,
	"agent_model" text,
	"agent_effort" text,
	"agent_context_window" text,
	"agent_permission_mode" text,
	"working_style" text,
	"voice" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "workspace_member_preference_pkey" PRIMARY KEY("organization_id","user_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "member_organization_user_unique" ON "member" ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "workspace_member_preference_user_id_idx" ON "workspace_member_preference" ("user_id");--> statement-breakpoint
ALTER TABLE "workspace_member_preference" ADD CONSTRAINT "workspace_member_preference_member_fkey" FOREIGN KEY ("organization_id","user_id") REFERENCES "member"("organization_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
CREATE OR REPLACE FUNCTION home_workspace_of(p_user_id text, p_except text DEFAULT NULL) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT m.organization_id
  FROM member m
  LEFT JOIN personal_workspace pw ON pw.organization_id = m.organization_id
  WHERE m.user_id = p_user_id AND (p_except IS NULL OR m.organization_id <> p_except)
  ORDER BY
    (SELECT max(a.created_at) FROM agent a WHERE a.organization_id = m.organization_id AND a.user_id = m.user_id) DESC NULLS LAST,
    (pw.organization_id IS NOT NULL) ASC,
    m.created_at ASC
  LIMIT 1
$$;--> statement-breakpoint
INSERT INTO "workspace_member_preference" ("organization_id", "user_id", "agent_model", "agent_effort", "agent_context_window", "agent_permission_mode", "working_style", "voice", "updated_at")
SELECT m."organization_id", m."user_id", p."agent_model", p."agent_effort", p."agent_context_window", p."agent_permission_mode", p."working_style", p."voice", p."updated_at"
FROM "member" m
JOIN "account_preference" p ON p."user_id" = m."user_id"
ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE FUNCTION workspace_member_preference_copy_on_join() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "workspace_member_preference" ("organization_id", "user_id", "agent_model", "agent_effort", "agent_context_window", "agent_permission_mode", "working_style", "voice", "updated_at")
  SELECT NEW."organization_id", NEW."user_id", p."agent_model", p."agent_effort", p."agent_context_window", p."agent_permission_mode", p."working_style", p."voice", p."updated_at"
  FROM "workspace_member_preference" p
  WHERE p."user_id" = NEW."user_id" AND p."organization_id" = home_workspace_of(NEW."user_id", NEW."organization_id")
  UNION ALL
  SELECT NEW."organization_id", NEW."user_id", a."agent_model", a."agent_effort", a."agent_context_window", a."agent_permission_mode", a."working_style", a."voice", a."updated_at"
  FROM "account_preference" a
  WHERE a."user_id" = NEW."user_id" AND home_workspace_of(NEW."user_id", NEW."organization_id") IS NULL
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "member_copy_preferences" AFTER INSERT ON "member" FOR EACH ROW EXECUTE FUNCTION workspace_member_preference_copy_on_join();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "app_sync_workspace_member_preference"() RETURNS trigger LANGUAGE plpgsql AS $app_sync$
DECLARE
	sync_topics jsonb := '[]';
	sync_topic jsonb;
	sync_batch text := '';
	sync_txid text := pg_current_xact_id()::text;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', OLD."user_id"::text));
	END IF;
	IF TG_OP <> 'DELETE' THEN
		sync_topics := sync_topics || jsonb_build_array(jsonb_build_array('account', NEW."user_id"::text));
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
CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "workspace_member_preference" FOR EACH ROW EXECUTE FUNCTION "app_sync_workspace_member_preference"();
--> statement-breakpoint
CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "workspace_member_preference" FOR EACH ROW WHEN (OLD."organization_id" IS DISTINCT FROM NEW."organization_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."agent_model" IS DISTINCT FROM NEW."agent_model" OR OLD."agent_effort" IS DISTINCT FROM NEW."agent_effort" OR OLD."agent_context_window" IS DISTINCT FROM NEW."agent_context_window" OR OLD."agent_permission_mode" IS DISTINCT FROM NEW."agent_permission_mode" OR OLD."working_style" IS DISTINCT FROM NEW."working_style" OR OLD."voice" IS DISTINCT FROM NEW."voice" OR OLD."created_at" IS DISTINCT FROM NEW."created_at") EXECUTE FUNCTION "app_sync_workspace_member_preference"();
