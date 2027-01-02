-- "admin_favorite" is declared no longer, and this release reads and writes it nowhere, but the release before it
-- still joins it in Admin > Users while this one migrates. The next release's migration drops it
-- (apps/web/server/README.md, "Dropping a column").
SELECT 1;
