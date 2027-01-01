-- "workspace_sandbox_script_run" is declared no longer, and this release keeps each script's latest run in Redis, but
-- the release before it still reads and writes the table while this one migrates. The next release's migration drops it
-- (apps/web/server/README.md, "Dropping a column").
SELECT 1;
