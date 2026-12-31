ALTER TABLE "installed_skill_file" ADD COLUMN "blob_key" text;--> statement-breakpoint
ALTER TABLE "installed_skill_file" ADD COLUMN "byte_count" integer;--> statement-breakpoint
ALTER TABLE "installed_skill_file" ALTER COLUMN "bytes" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "installed_skill_file" ADD CONSTRAINT "installed_skill_file_byte_count_bound" CHECK ("byte_count" <= 3000000 and ("path" <> 'SKILL.md' or "byte_count" <= 65536));--> statement-breakpoint
ALTER TABLE "installed_skill_file" ADD CONSTRAINT "installed_skill_file_storage" CHECK (num_nonnulls("bytes", "blob_key") > 0 and ("blob_key" is null) = ("byte_count" is null));--> statement-breakpoint
CREATE OR REPLACE FUNCTION "installed_skill_file_blob_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "attachment_blob_tombstone" ("key") VALUES (OLD."blob_key") ON CONFLICT ("key") DO NOTHING;
	RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER "installed_skill_file_blob_tombstone" AFTER DELETE ON "installed_skill_file" FOR EACH ROW
	WHEN (OLD."blob_key" IS NOT NULL)
	EXECUTE FUNCTION "installed_skill_file_blob_tombstone"();
