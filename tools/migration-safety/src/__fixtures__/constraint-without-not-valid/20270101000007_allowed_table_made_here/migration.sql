CREATE TABLE "note" ("id" uuid);
--> statement-breakpoint
ALTER TABLE "note" ADD CONSTRAINT "note_id" CHECK ("id" IS NOT NULL);
