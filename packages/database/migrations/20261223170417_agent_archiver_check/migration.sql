ALTER TABLE "agent" ADD CONSTRAINT "agent_archived_by" CHECK (("archived_at" is null) = ("archived_by" is null)) NOT VALID;
