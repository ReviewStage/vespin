-- "machine_command_listener" and "machine_command_device_listener" are declared no longer, and this release reads and
-- writes them nowhere (Redis holds who listens), but the release before it still does while this one migrates. The next
-- release's migration drops both (apps/web/server/README.md, "Dropping a column").
SELECT 1;
