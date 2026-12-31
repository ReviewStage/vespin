-- "preview_fork_scrub" and "production_database" are declared no longer, and this release reads and writes them
-- nowhere, but the release before it still writes "production_database" when it builds. The next release's migration
-- drops both (apps/web/server/README.md, "Dropping a column").
SELECT 1;
