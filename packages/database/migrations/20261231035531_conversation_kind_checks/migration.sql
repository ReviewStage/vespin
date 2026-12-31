-- Production held 4 `main` and 4 `observed` conversations on 2026-12-31, the newest last active on 2026-10-08, and no code writes either kind. Their messages and turns go with them.
DELETE FROM "conversations" WHERE "kind" IN ('main', 'observed');--> statement-breakpoint
-- Added unvalidated, so neither add scans under its lock; the next migration validates both.
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_kind" CHECK ("kind" in ('child', 'agent')) NOT VALID;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_child_parent" CHECK (("kind" = 'child') = ("parent_conversation_id" is not null)) NOT VALID;
