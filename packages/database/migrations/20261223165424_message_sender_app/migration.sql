-- 415 rows of October and November carry the app's old name, which clients already read as "app". The CHECK that follows refuses it.
CREATE TABLE "_cleanup_message_sender" (
	"message_id" uuid PRIMARY KEY,
	"sender" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
WITH "renamed" AS (
	UPDATE "messages" SET "sender" = 'app' WHERE "sender" = 'luke' RETURNING "id"
)
INSERT INTO "_cleanup_message_sender" ("message_id", "sender") SELECT "id", 'luke' FROM "renamed";
