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
			LOCK TABLE "public"."user", "public"."session", "public"."account", "public"."verification", "public"."jwks", "public"."rate_limit", "public"."oauth_client", "public"."oauth_refresh_token", "public"."oauth_access_token", "public"."oauth_consent", "public"."oauth_resource", "public"."oauth_client_resource", "public"."oauth_client_assertion", "public"."organization", "public"."member", "public"."invitation", "public"."personal_workspace", "public"."workspace_former_slug", "public"."workspace_preference", "public"."workspace_experiment", "public"."workspace_billing", "public"."account_preference", "public"."account_sound_choice", "public"."account_view_choice", "public"."device_login_limit", "public"."workspace_member_preference" IN ACCESS EXCLUSIVE MODE;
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
ALTER TABLE "public"."user" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."user" RENAME CONSTRAINT "user_email_unique" TO "user_email_key";
--> statement-breakpoint
CREATE VIEW "public"."user" AS SELECT * FROM "iam"."user";
--> statement-breakpoint
ALTER TABLE "public"."session" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."session" RENAME CONSTRAINT "session_user_id_user_id_fk" TO "session_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."session" RENAME CONSTRAINT "session_token_unique" TO "session_token_key";
--> statement-breakpoint
CREATE VIEW "public"."session" AS SELECT * FROM "iam"."session";
--> statement-breakpoint
ALTER TABLE "public"."account" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."account" RENAME CONSTRAINT "account_user_id_user_id_fk" TO "account_user_id_user_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."account" AS SELECT * FROM "iam"."account";
--> statement-breakpoint
ALTER TABLE "public"."verification" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."verification" AS SELECT * FROM "iam"."verification";
--> statement-breakpoint
ALTER TABLE "public"."jwks" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."jwks" AS SELECT * FROM "iam"."jwks";
--> statement-breakpoint
ALTER TABLE "public"."rate_limit" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."rate_limit" AS SELECT * FROM "iam"."rate_limit";
--> statement-breakpoint
ALTER TABLE "public"."oauth_client" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_client" RENAME CONSTRAINT "oauth_client_user_id_user_id_fk" TO "oauth_client_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_client" RENAME CONSTRAINT "oauth_client_client_id_unique" TO "oauth_client_client_id_key";
--> statement-breakpoint
CREATE VIEW "public"."oauth_client" AS SELECT * FROM "iam"."oauth_client";
--> statement-breakpoint
ALTER TABLE "public"."oauth_refresh_token" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_refresh_token" RENAME CONSTRAINT "oauth_refresh_token_client_id_oauth_client_client_id_fk" TO "oauth_refresh_token_client_id_oauth_client_client_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_refresh_token" RENAME CONSTRAINT "oauth_refresh_token_session_id_session_id_fk" TO "oauth_refresh_token_session_id_session_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_refresh_token" RENAME CONSTRAINT "oauth_refresh_token_user_id_user_id_fk" TO "oauth_refresh_token_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_refresh_token" RENAME CONSTRAINT "oauth_refresh_token_token_unique" TO "oauth_refresh_token_token_key";
--> statement-breakpoint
CREATE VIEW "public"."oauth_refresh_token" AS SELECT * FROM "iam"."oauth_refresh_token";
--> statement-breakpoint
ALTER TABLE "public"."oauth_access_token" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_access_token" RENAME CONSTRAINT "oauth_access_token_client_id_oauth_client_client_id_fk" TO "oauth_access_token_client_id_oauth_client_client_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_access_token" RENAME CONSTRAINT "oauth_access_token_session_id_session_id_fk" TO "oauth_access_token_session_id_session_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_access_token" RENAME CONSTRAINT "oauth_access_token_user_id_user_id_fk" TO "oauth_access_token_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_access_token" RENAME CONSTRAINT "oauth_access_token_refresh_id_oauth_refresh_token_id_fk" TO "oauth_access_token_refresh_id_oauth_refresh_token_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_access_token" RENAME CONSTRAINT "oauth_access_token_token_unique" TO "oauth_access_token_token_key";
--> statement-breakpoint
CREATE VIEW "public"."oauth_access_token" AS SELECT * FROM "iam"."oauth_access_token";
--> statement-breakpoint
ALTER TABLE "public"."oauth_consent" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_consent" RENAME CONSTRAINT "oauth_consent_client_id_oauth_client_client_id_fk" TO "oauth_consent_client_id_oauth_client_client_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_consent" RENAME CONSTRAINT "oauth_consent_user_id_user_id_fk" TO "oauth_consent_user_id_user_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."oauth_consent" AS SELECT * FROM "iam"."oauth_consent";
--> statement-breakpoint
ALTER TABLE "public"."oauth_resource" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_resource" RENAME CONSTRAINT "oauth_resource_identifier_unique" TO "oauth_resource_identifier_key";
--> statement-breakpoint
CREATE VIEW "public"."oauth_resource" AS SELECT * FROM "iam"."oauth_resource";
--> statement-breakpoint
ALTER TABLE "public"."oauth_client_resource" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_client_resource" RENAME CONSTRAINT "oauth_client_resource_client_id_oauth_client_client_id_fk" TO "oauth_client_resource_client_id_oauth_client_client_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."oauth_client_resource" RENAME CONSTRAINT "oauth_client_resource_resource_id_oauth_resource_identifier_fk" TO "oauth_client_resource_dn2L1gs9Dolm_fkey";
--> statement-breakpoint
CREATE VIEW "public"."oauth_client_resource" AS SELECT * FROM "iam"."oauth_client_resource";
--> statement-breakpoint
ALTER TABLE "public"."oauth_client_assertion" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."oauth_client_assertion" AS SELECT * FROM "iam"."oauth_client_assertion";
--> statement-breakpoint
ALTER TABLE "public"."organization" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."organization" AS SELECT * FROM "iam"."organization";
--> statement-breakpoint
ALTER TABLE "public"."member" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."member" AS SELECT * FROM "iam"."member";
--> statement-breakpoint
ALTER TABLE "public"."invitation" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."invitation" AS SELECT * FROM "iam"."invitation";
--> statement-breakpoint
ALTER TABLE "public"."personal_workspace" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."personal_workspace" AS SELECT * FROM "iam"."personal_workspace";
--> statement-breakpoint
ALTER TABLE "public"."workspace_former_slug" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."workspace_former_slug" RENAME TO "former_slug";
--> statement-breakpoint
ALTER TABLE "iam"."former_slug" RENAME CONSTRAINT "workspace_former_slug_organization_id_organization_id_fkey" TO "former_slug_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."former_slug" RENAME CONSTRAINT "workspace_former_slug_pkey" TO "former_slug_pkey";
--> statement-breakpoint
CREATE VIEW "public"."workspace_former_slug" AS SELECT * FROM "iam"."former_slug";
--> statement-breakpoint
ALTER TABLE "public"."workspace_preference" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."workspace_preference" AS SELECT * FROM "iam"."workspace_preference";
--> statement-breakpoint
ALTER TABLE "public"."workspace_experiment" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."workspace_experiment" RENAME TO "experiment";
--> statement-breakpoint
ALTER TABLE "iam"."experiment" RENAME CONSTRAINT "workspace_experiment_organization_id_organization_id_fkey" TO "experiment_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."experiment" RENAME CONSTRAINT "workspace_experiment_changed_by_user_id_fkey" TO "experiment_changed_by_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."experiment" RENAME CONSTRAINT "workspace_experiment_pkey" TO "experiment_pkey";
--> statement-breakpoint
CREATE VIEW "public"."workspace_experiment" AS SELECT * FROM "iam"."experiment";
--> statement-breakpoint
ALTER TABLE "public"."workspace_billing" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."workspace_billing" RENAME TO "billing";
--> statement-breakpoint
ALTER TABLE "iam"."billing" RENAME CONSTRAINT "workspace_billing_organization_id_organization_id_fkey" TO "billing_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."billing" RENAME CONSTRAINT "workspace_billing_pkey" TO "billing_pkey";
--> statement-breakpoint
CREATE VIEW "public"."workspace_billing" AS SELECT * FROM "iam"."billing";
--> statement-breakpoint
ALTER TABLE "public"."account_preference" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."account_preference" RENAME CONSTRAINT "account_preference_user_id_user_id_fk" TO "account_preference_user_id_user_id_fkey";
--> statement-breakpoint
CREATE VIEW "public"."account_preference" AS SELECT * FROM "iam"."account_preference";
--> statement-breakpoint
ALTER TABLE "public"."account_sound_choice" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."account_sound_choice" RENAME TO "sound_choice";
--> statement-breakpoint
ALTER TABLE "iam"."sound_choice" RENAME CONSTRAINT "account_sound_choice_user_id_user_id_fkey" TO "sound_choice_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."sound_choice" RENAME CONSTRAINT "account_sound_choice_pkey" TO "sound_choice_pkey";
--> statement-breakpoint
CREATE VIEW "public"."account_sound_choice" AS SELECT * FROM "iam"."sound_choice";
--> statement-breakpoint
ALTER TABLE "public"."account_view_choice" SET SCHEMA "iam";
--> statement-breakpoint
ALTER TABLE "iam"."account_view_choice" RENAME TO "view_choice";
--> statement-breakpoint
ALTER TABLE "iam"."view_choice" RENAME CONSTRAINT "account_view_choice_user_id_user_id_fkey" TO "view_choice_user_id_user_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."view_choice" RENAME CONSTRAINT "account_view_choice_organization_id_organization_id_fkey" TO "view_choice_organization_id_organization_id_fkey";
--> statement-breakpoint
ALTER TABLE "iam"."view_choice" RENAME CONSTRAINT "account_view_choice_pkey" TO "view_choice_pkey";
--> statement-breakpoint
CREATE VIEW "public"."account_view_choice" AS SELECT * FROM "iam"."view_choice";
--> statement-breakpoint
ALTER TABLE "public"."device_login_limit" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."device_login_limit" AS SELECT * FROM "iam"."device_login_limit";
--> statement-breakpoint
ALTER TABLE "public"."workspace_member_preference" SET SCHEMA "iam";
--> statement-breakpoint
CREATE VIEW "public"."workspace_member_preference" AS SELECT * FROM "iam"."workspace_member_preference";
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."workspace_member_preference_copy_on_join"()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  INSERT INTO "iam"."workspace_member_preference" ("organization_id", "user_id", "agent_model", "agent_effort", "agent_context_window", "agent_permission_mode", "working_style", "voice", "updated_at")
  SELECT NEW."organization_id", NEW."user_id", p."agent_model", p."agent_effort", p."agent_context_window", p."agent_permission_mode", p."working_style", p."voice", p."updated_at"
  FROM "iam"."workspace_member_preference" p
  WHERE p."user_id" = NEW."user_id" AND p."organization_id" = home_workspace_of(NEW."user_id", NEW."organization_id")
  UNION ALL
  SELECT NEW."organization_id", NEW."user_id", a."agent_model", a."agent_effort", a."agent_context_window", a."agent_permission_mode", a."working_style", a."voice", a."updated_at"
  FROM "iam"."account_preference" a
  WHERE a."user_id" = NEW."user_id" AND home_workspace_of(NEW."user_id", NEW."organization_id") IS NULL
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$function$;
