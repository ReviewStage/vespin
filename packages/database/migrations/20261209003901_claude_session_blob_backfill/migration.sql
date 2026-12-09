-- The cursor of the sweep that moves the base64 claude_session_entries kept before 20261209000616_claude_session_blobs
-- into Blob: the id it has walked to, and a lease so one sweep moves at a time. Dropped once the walk is done.
CREATE TABLE "claude_session_blob_backfill" (
	"id" integer PRIMARY KEY DEFAULT 1,
	"after" bigint DEFAULT 0 NOT NULL,
	"leased_until" timestamp with time zone,
	CONSTRAINT "claude_session_blob_backfill_one" CHECK ("id" = 1)
);
--> statement-breakpoint
INSERT INTO "claude_session_blob_backfill" ("id") VALUES (1);
