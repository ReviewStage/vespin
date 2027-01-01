-- "github_mention_agent" is declared no longer, and this release reads and writes it nowhere, but the release before
-- it still names it while this one migrates. A later release's migration drops it
-- (apps/web/server/README.md, "Dropping a column").
SELECT 1;
