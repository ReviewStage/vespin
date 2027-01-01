-- "agent_runner_lease" and "sandbox_terminal_lease" are declared no longer, and this release reads and writes them
-- nowhere, but the release before it still writes "agent_runner_lease" while this one migrates. The next release's
-- migration drops both (apps/web/server/README.md, "Dropping a column").
SELECT 1;
