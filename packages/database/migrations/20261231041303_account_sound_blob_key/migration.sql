-- Expand step of moving a member's sounds from "account_sound"."bytes" into the Blob store. Production holds no sound
-- (counted Dec 31, 2026), so there is no byte to copy: from here every sound is written to Blob and named by
-- "blob_key", and nothing declares "bytes". Both columns are nullable while the previous deployment still inserts
-- "bytes" alone. A later migration requires "blob_key" and drops "bytes".
ALTER TABLE "account_sound" ADD COLUMN "blob_key" text;--> statement-breakpoint
ALTER TABLE "account_sound" ALTER COLUMN "bytes" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "account_sound" DROP CONSTRAINT "account_sound_bytes_bound", ADD CONSTRAINT "account_sound_bytes_bound" CHECK ("byte_count" <= 3300000);
--> statement-breakpoint
-- A deleted sound's object is tombstoned for the purge to delete, whether the row went by itself or with its account.
CREATE OR REPLACE FUNCTION "account_sound_blob_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "attachment_blob_tombstone" ("key") VALUES (OLD."blob_key")
	ON CONFLICT ("key") DO NOTHING;
	RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "account_sound_blob_tombstone" AFTER DELETE ON "account_sound" FOR EACH ROW
	WHEN (OLD."blob_key" IS NOT NULL)
	EXECUTE FUNCTION "account_sound_blob_tombstone"();
