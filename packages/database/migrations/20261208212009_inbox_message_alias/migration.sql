CREATE TABLE "inbox_message_alias" (
	"twin_id" uuid PRIMARY KEY,
	"message_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inbox_message" ADD COLUMN "item_text" text;