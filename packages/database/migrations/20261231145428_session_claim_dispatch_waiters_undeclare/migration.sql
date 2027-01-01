-- "session_claim" and "dispatch_waiters" are declared no longer, and this release keeps both in Redis, but the release
-- before it still writes them while this one migrates. The next release's migration drops both
-- (apps/web/server/README.md, "Dropping a column").
SELECT 1;
