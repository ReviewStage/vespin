-- DROP TABLE fires no row trigger, so the objects the rows of "claude_session_entries" named are tombstoned here for the
-- purge. This is apart from 20270102055527_drop_claude_session_entries because a migration is one transaction, and that
-- one holds "conversations". Nothing writes a "session-entries/" key any longer, so this waits on no live write.
WITH "released" AS (
	DELETE FROM "claude_session_blob" WHERE "key" LIKE 'session-entries/%' RETURNING "key"
)
INSERT INTO "attachment_blob_tombstone" ("key")
SELECT "key" FROM "released"
ON CONFLICT ("key") DO NOTHING;
