ALTER TABLE "member_presence" ADD COLUMN "last_messaged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "member_presence" ALTER COLUMN "last_active_at" DROP NOT NULL;