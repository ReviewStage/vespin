-- "host_workspace_seed_failure" is declared no longer, and this release keeps a Mac's failed copies in Redis, but the
-- release before it still reads and writes the table while this one migrates. The next release's migration drops it
-- (apps/web/server/README.md, "Dropping a column").
SELECT 1;
