CREATE TABLE "google_oauth_grant" (
	"provider" text,
	"connect_subject" text,
	"user_id" text NOT NULL,
	"sealed_refresh_token" text NOT NULL,
	"sealed_access_token" text NOT NULL,
	"access_token_expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "google_oauth_grant_pkey" PRIMARY KEY("provider","connect_subject")
);
--> statement-breakpoint
ALTER TABLE "google_oauth_grant" ADD CONSTRAINT "google_oauth_grant_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;