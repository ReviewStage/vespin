-- "device_login_limit", "host_pairing_guess" and "github_rate_hold" are declared no longer, and this release keeps all
-- three in Redis, but the release before it still reads and writes them while this one migrates. The next release's
-- migration drops them (apps/web/server/README.md, "Dropping a column").
SELECT 1;
