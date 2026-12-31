-- Left NOT VALID, so the locks on "turns" and "agent" last only for the catalog change. The next folder clears
-- the ids of deleted agents and validates the key.
ALTER TABLE "turns" ADD CONSTRAINT "turns_cancel_requested_by_agent_id_fkey" FOREIGN KEY ("cancel_requested_by") REFERENCES "agent"("id") ON DELETE SET NULL NOT VALID;
