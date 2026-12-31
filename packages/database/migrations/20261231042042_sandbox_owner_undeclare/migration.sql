-- "sandbox_owner" is declared no longer, and this release reads and writes it nowhere: "sandbox" holds each sandbox's
-- owner. The release before it still writes both, through "sandbox_identity_mirror", while this one migrates. A later
-- release's migration drops the table (apps/web/server/README.md, "Dropping a column").
SELECT 1;
