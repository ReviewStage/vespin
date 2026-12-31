-- Nothing has declared, read or written "bytes" since 20261231041205_device_agent_request_blob.
ALTER TABLE "device_agent_request" DROP COLUMN IF EXISTS "bytes";
