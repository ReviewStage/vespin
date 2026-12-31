-- "usage_charge" and "workspace_billing" are declared no longer, and this release reads and writes them nowhere, but
-- the release before it still reads "usage_charge" while this one migrates. The next release's migration drops both
-- (apps/web/server/README.md, "Dropping a column").
SELECT 1;
