CREATE TABLE "composer_draft_clear" (
	"user_id" text,
	"organization_id" text,
	"place_key" text,
	"cleared_at" timestamp with time zone NOT NULL,
	CONSTRAINT "composer_draft_clear_pkey" PRIMARY KEY("user_id","organization_id","place_key")
);
--> statement-breakpoint
CREATE INDEX "composer_draft_clear_user_cleared" ON "composer_draft_clear" ("user_id","cleared_at");--> statement-breakpoint
CREATE INDEX "composer_draft_clear_organization" ON "composer_draft_clear" ("organization_id");--> statement-breakpoint
ALTER TABLE "composer_draft_clear" ADD CONSTRAINT "composer_draft_clear_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "composer_draft_clear" ADD CONSTRAINT "composer_draft_clear_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;