-- "workspace_member_preference" moves into "member"."preferences" and is declared no longer. The release before this one
-- still reads and writes the table while this one migrates, so its writes are carried over until the next release's
-- migration drops the table (apps/web/server/README.md, "Dropping a column").
CREATE FUNCTION "workspace_member_preference_carry_over"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	was jsonb := jsonb_build_object(
		'agentModel', OLD."agent_model",
		'agentEffort', OLD."agent_effort",
		'agentContextWindow', OLD."agent_context_window",
		'agentPermissionMode', OLD."agent_permission_mode",
		'workingStyle', OLD."working_style",
		'voice', OLD."voice",
		'updatedAt', to_char(OLD."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
	);
	now_is jsonb := jsonb_build_object(
		'agentModel', NEW."agent_model",
		'agentEffort', NEW."agent_effort",
		'agentContextWindow', NEW."agent_context_window",
		'agentPermissionMode', NEW."agent_permission_mode",
		'workingStyle', NEW."working_style",
		'voice', NEW."voice",
		'updatedAt', to_char(NEW."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
	);
BEGIN
	UPDATE "member" SET "preferences" = "preferences" || (
		SELECT coalesce(jsonb_object_agg(k."key", k."value"), '{}') FROM jsonb_each(now_is) k
		WHERE k."value" IS DISTINCT FROM was -> k."key"
	)
	WHERE "organization_id" = NEW."organization_id" AND "user_id" = NEW."user_id";
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "carry_over" AFTER INSERT OR UPDATE ON "workspace_member_preference" FOR EACH ROW EXECUTE FUNCTION "workspace_member_preference_carry_over"();
--> statement-breakpoint
-- A write carried over notifies the account through "member"'s own capture.
DROP TRIGGER IF EXISTS "app_sync_write" ON "workspace_member_preference";
--> statement-breakpoint
DROP TRIGGER IF EXISTS "app_sync_update" ON "workspace_member_preference";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "app_sync_workspace_member_preference"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "member_copy_preferences" ON "member";
--> statement-breakpoint
DROP FUNCTION IF EXISTS "workspace_member_preference_copy_on_join"();
--> statement-breakpoint
-- A first workspace starts from the account's own choices. They stand in "account_preference" until they move into
-- "user"."preferences", whose keys win, and that table may be dropped before or after this runs.
CREATE FUNCTION "member_preferences_copy_on_join"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	home text := home_workspace_of(NEW."user_id", NEW."organization_id");
	copied jsonb;
	account jsonb;
BEGIN
	IF home IS NOT NULL THEN
		SELECT m."preferences" INTO copied FROM "member" m WHERE m."organization_id" = home AND m."user_id" = NEW."user_id";
	ELSE
		IF to_regclass('public.account_preference') IS NOT NULL THEN
			SELECT jsonb_strip_nulls(jsonb_build_object(
				'agentModel', a."agent_model",
				'agentEffort', a."agent_effort",
				'agentContextWindow', a."agent_context_window",
				'agentPermissionMode', a."agent_permission_mode",
				'workingStyle', a."working_style",
				'voice', a."voice",
				'updatedAt', to_char(a."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
			)) INTO copied FROM "account_preference" a WHERE a."user_id" = NEW."user_id";
		END IF;
		SELECT jsonb_object_agg(k."key", k."value") INTO account
		FROM "user" u CROSS JOIN LATERAL jsonb_each(u."preferences") k
		WHERE u."id" = NEW."user_id"
			AND k."key" IN ('agentModel', 'agentEffort', 'agentContextWindow', 'agentPermissionMode', 'workingStyle', 'voice', 'updatedAt');
		copied := coalesce(copied, '{}') || coalesce(account, '{}');
	END IF;
	NEW."preferences" := coalesce(copied, '{}') || NEW."preferences";
	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "member_copy_preferences" BEFORE INSERT ON "member" FOR EACH ROW EXECUTE FUNCTION "member_preferences_copy_on_join"();
--> statement-breakpoint
-- Keys already in "preferences" win, so a second run changes nothing.
UPDATE "member" m SET "preferences" = jsonb_strip_nulls(jsonb_build_object(
	'agentModel', p."agent_model",
	'agentEffort', p."agent_effort",
	'agentContextWindow', p."agent_context_window",
	'agentPermissionMode', p."agent_permission_mode",
	'workingStyle', p."working_style",
	'voice', p."voice",
	'updatedAt', to_char(p."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
)) || m."preferences"
FROM "workspace_member_preference" p
WHERE p."organization_id" = m."organization_id" AND p."user_id" = m."user_id";
