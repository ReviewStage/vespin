-- No code has opened or read a `main` or `observed` conversation since agents replaced both, and no agent names one, so no delete could reach these rows. Their messages, turns, and session entries cascade with them.
DELETE FROM "conversations" WHERE "kind" IN ('main', 'observed');
