-- "agent_viewer" and "member_presence" are declared no longer, and this release keeps both in Redis, but the release
-- before it still reads and writes them while this one migrates. The next release's migration drops both
-- (apps/web/server/README.md, "Dropping a column").
SELECT 1;
