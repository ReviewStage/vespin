-- "agent_recording_session" is declared no longer, and this release keeps it in Redis, but the release before it still
-- writes it while this one migrates. The next release's migration drops it
-- (apps/web/server/README.md, "Dropping a column").
SELECT 1;
