-- Contract step of 20261231041121_machine_command_recording_blob, which moved a machine's recording into Blob.
-- Nothing has read, written, or declared "recording" since.
ALTER TABLE "machine_command" DROP COLUMN IF EXISTS "recording";
