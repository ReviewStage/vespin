-- "claude_session_entries" becomes "claude_session_entry" when a later online folder partitions it. A deploy leaves that
-- folder pending on a table this large, so until it has run this view carries the new name for the code that uses it.
CREATE VIEW "claude_session_entry" AS SELECT * FROM "claude_session_entries";
