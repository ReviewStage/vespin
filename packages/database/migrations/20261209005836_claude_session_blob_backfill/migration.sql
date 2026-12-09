-- The cursor of the sweep that moves the base64 claude_session_entries kept before 20261209000616_claude_session_blobs
-- into Blob: the id it has walked to; which pass it is on (1 the walk, 2 the recheck, 3 done); the ids the walk passed
-- because they changed while being moved, which the recheck revisits; and a lease so one sweep moves at a time.
-- Dropped once the walk is done.
CREATE TABLE IF NOT EXISTS "claude_session_blob_backfill" (
	"id" integer PRIMARY KEY DEFAULT 1,
	"after" bigint DEFAULT 0 NOT NULL,
	"pass" smallint DEFAULT 1 NOT NULL,
	"passed" bigint[] DEFAULT '{}'::bigint[] NOT NULL,
	"leased_until" timestamp with time zone,
	CONSTRAINT "claude_session_blob_backfill_one" CHECK ("id" = 1)
);
--> statement-breakpoint
ALTER TABLE "claude_session_blob_backfill" ADD COLUMN IF NOT EXISTS "pass" smallint DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "claude_session_blob_backfill" ADD COLUMN IF NOT EXISTS "passed" bigint[] DEFAULT '{}'::bigint[] NOT NULL;
--> statement-breakpoint
INSERT INTO "claude_session_blob_backfill" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;
