CREATE UNIQUE INDEX IF NOT EXISTS "member_organization_user_unique" ON "member" ("organization_id","user_id");--> statement-breakpoint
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
ALTER TABLE "account_chatgpt_device_login" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "account_gemini_plan_login" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "account_provider_key" ADD COLUMN "organization_id" text;--> statement-breakpoint
UPDATE "account_chatgpt_device_login" SET "organization_id" = home_workspace_of("user_id");--> statement-breakpoint
UPDATE "account_gemini_plan_login" SET "organization_id" = home_workspace_of("user_id");--> statement-breakpoint
UPDATE "account_provider_key" SET "organization_id" = home_workspace_of("user_id");--> statement-breakpoint
DELETE FROM "account_chatgpt_device_login" WHERE "organization_id" IS NULL;--> statement-breakpoint
DELETE FROM "account_gemini_plan_login" WHERE "organization_id" IS NULL;--> statement-breakpoint
DELETE FROM "account_provider_key" WHERE "organization_id" IS NULL;--> statement-breakpoint
INSERT INTO "account_provider_key" (
  "organization_id", "user_id", "provider", "kind", "key_version", "sealed_data_key", "sealed_key",
  "hint", "status", "status_at", "fast_access", "access_expires_at", "for_agents", "limit_resets_at",
  "usage_percent", "usage_window_mins", "usage_resets_at", "usage_windows", "usage_heard_at",
  "usage_asked_at", "reset_credits", "stop_at_percent", "position", "label", "account_email",
  "base_url", "created_at"
)
SELECT
  m."organization_id", k."user_id", k."provider", k."kind", k."key_version", k."sealed_data_key",
  k."sealed_key", k."hint", k."status", k."status_at", k."fast_access", k."access_expires_at",
  k."for_agents", k."limit_resets_at", k."usage_percent", k."usage_window_mins", k."usage_resets_at",
  k."usage_windows", k."usage_heard_at", k."usage_asked_at", k."reset_credits", k."stop_at_percent",
  k."position", k."label", k."account_email", k."base_url", k."created_at"
FROM "account_provider_key" k
JOIN "member" m ON m."user_id" = k."user_id" AND m."organization_id" <> k."organization_id"
WHERE k."kind" = 'api_key';--> statement-breakpoint
UPDATE "agent" a SET "subscription_id" = twin."id"
FROM "account_provider_key" original
JOIN "account_provider_key" twin
  ON twin."user_id" = original."user_id"
  AND twin."provider" = original."provider"
  AND twin."kind" = original."kind"
  AND twin."sealed_key" = original."sealed_key"
WHERE a."subscription_id" = original."id"
  AND original."kind" = 'api_key'
  AND original."organization_id" <> a."organization_id"
  AND twin."organization_id" = a."organization_id";--> statement-breakpoint
UPDATE "agent" a SET "subscription_id" = NULL
FROM "account_provider_key" k
WHERE a."subscription_id" = k."id" AND k."organization_id" <> a."organization_id";--> statement-breakpoint
ALTER TABLE "account_chatgpt_device_login" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "account_gemini_plan_login" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "account_provider_key" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
DROP INDEX "account_provider_key_order";--> statement-breakpoint
CREATE INDEX "account_provider_key_order" ON "account_provider_key" ("organization_id","user_id","provider","kind","position");--> statement-breakpoint
ALTER TABLE "account_chatgpt_device_login" ADD CONSTRAINT "account_chatgpt_device_login_member_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "member"("organization_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "account_gemini_plan_login" ADD CONSTRAINT "account_gemini_plan_login_member_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "member"("organization_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "account_provider_key" ADD CONSTRAINT "account_provider_key_member_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "member"("organization_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
CREATE OR REPLACE FUNCTION provider_key_home_workspace_fill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."organization_id" IS NULL THEN
    NEW."organization_id" := home_workspace_of(NEW."user_id");
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "account_chatgpt_device_login_home_workspace_fill" BEFORE INSERT ON "account_chatgpt_device_login" FOR EACH ROW EXECUTE FUNCTION provider_key_home_workspace_fill();--> statement-breakpoint
CREATE TRIGGER "account_gemini_plan_login_home_workspace_fill" BEFORE INSERT ON "account_gemini_plan_login" FOR EACH ROW EXECUTE FUNCTION provider_key_home_workspace_fill();--> statement-breakpoint
CREATE TRIGGER "account_provider_key_home_workspace_fill" BEFORE INSERT ON "account_provider_key" FOR EACH ROW EXECUTE FUNCTION provider_key_home_workspace_fill();
