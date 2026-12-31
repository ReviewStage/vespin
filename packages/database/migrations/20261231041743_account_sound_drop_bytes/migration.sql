-- Contract step of 20261231041303_account_sound_blob_key: every sound is written to Blob and nothing declares "bytes".
-- SET NOT NULL comes first, so a sound the deployment before that one kept in "bytes" alone stops this migration
-- rather than losing its audio.
ALTER TABLE "account_sound" ALTER COLUMN "blob_key" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "account_sound" DROP COLUMN IF EXISTS "bytes";
