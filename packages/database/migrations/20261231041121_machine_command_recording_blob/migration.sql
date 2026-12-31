-- Expand step of moving a machine's recording into Blob. "recording" leaves the schema here and stays in the table,
-- since the live deployment still writes it; a later migration drops it. Nothing is backfilled: a command's row is
-- deleted once it is answered, so no recording outlives its call.
ALTER TABLE "machine_command" DROP CONSTRAINT "machine_command_recording_bound";--> statement-breakpoint
ALTER TABLE "machine_command" ADD COLUMN "recording_blob_key" text;--> statement-breakpoint
ALTER TABLE "machine_command" ADD COLUMN "recording_bytes" integer;--> statement-breakpoint
ALTER TABLE "machine_command" ADD CONSTRAINT "machine_command_recording_stored" CHECK (("recording_blob_key" is null) = ("recording_bytes" is null) and ("recording_bytes" is null or "recording_bytes" between 1 and 3300000));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "machine_command_blob_tombstone"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO "attachment_blob_tombstone" ("key") VALUES (OLD."recording_blob_key")
	ON CONFLICT ("key") DO NOTHING;
	RETURN NULL;
END
$$;
--> statement-breakpoint
-- A recording sent twice for one command replaces the first, so its object goes too.
CREATE TRIGGER "machine_command_blob_tombstone" AFTER DELETE OR UPDATE OF "recording_blob_key" ON "machine_command" FOR EACH ROW
	WHEN (OLD."recording_blob_key" IS NOT NULL)
	EXECUTE FUNCTION "machine_command_blob_tombstone"();
