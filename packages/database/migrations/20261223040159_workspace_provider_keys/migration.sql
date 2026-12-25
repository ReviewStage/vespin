CREATE INDEX IF NOT EXISTS "agent_org_user_created" ON "agent" ("organization_id","user_id","created_at");--> statement-breakpoint
ALTER TABLE "account_chatgpt_device_login" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "account_gemini_plan_login" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "account_provider_key" ADD COLUMN "organization_id" text;--> statement-breakpoint
UPDATE "account_chatgpt_device_login" SET "organization_id" = home_workspace_of("user_id");--> statement-breakpoint
UPDATE "account_gemini_plan_login" SET "organization_id" = home_workspace_of("user_id");--> statement-breakpoint
UPDATE "account_provider_key" SET "organization_id" = home_workspace_of("user_id");--> statement-breakpoint
DELETE FROM "account_chatgpt_device_login" WHERE "organization_id" IS NULL;--> statement-breakpoint
DELETE FROM "account_gemini_plan_login" WHERE "organization_id" IS NULL;--> statement-breakpoint
DELETE FROM "account_provider_key" WHERE "organization_id" IS NULL;--> statement-breakpoint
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
