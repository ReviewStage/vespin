-- The retention sweep (`packages/service/src/maintenance/retention-app.ts`) deletes up to 200,000 of this table's rows
-- an hour. At the default scale factor of 0.2, autovacuum waits for 2.4 million dead ones; at 0.01 it starts at about
-- 120,000, so the pages the sweep frees are written again rather than the file growing. The TOAST table, which holds
-- most of the bytes, takes both settings from its parent. This writes the catalog alone, under SHARE UPDATE EXCLUSIVE,
-- which blocks neither reads nor writes.
ALTER TABLE "claude_session_entries" SET (autovacuum_vacuum_scale_factor = 0.01, autovacuum_vacuum_cost_limit = 2000);
