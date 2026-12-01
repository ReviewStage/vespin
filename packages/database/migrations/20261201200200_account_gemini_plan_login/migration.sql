CREATE TABLE "account_gemini_plan_login" (
	"login_id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"sandbox_name" text NOT NULL,
	"command_id" text,
	"code_sent_at" timestamp with time zone,
	"outcome" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "account_gemini_plan_login_user" ON "account_gemini_plan_login" ("user_id");--> statement-breakpoint
ALTER TABLE "account_gemini_plan_login" ADD CONSTRAINT "account_gemini_plan_login_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;