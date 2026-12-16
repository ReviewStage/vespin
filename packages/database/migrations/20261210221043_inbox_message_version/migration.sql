CREATE TABLE "inbox_message_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"message_id" uuid NOT NULL,
	"text" text NOT NULL,
	"written_at" timestamp with time zone NOT NULL,
	"replaced_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "inbox_message_version_message" ON "inbox_message_version" ("message_id","replaced_at");--> statement-breakpoint
ALTER TABLE "inbox_message_version" ADD CONSTRAINT "inbox_message_version_message_id_inbox_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "inbox_message"("id") ON DELETE CASCADE;