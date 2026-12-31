-- These tables update the same rows often. A lower fillfactor leaves room on each page for the next row
-- version, which an update of unindexed columns needs to be HOT. It is metadata: only pages filled from now
-- on follow it, and the SHARE UPDATE EXCLUSIVE lock blocks no read or write.
ALTER TABLE "turns" SET (fillfactor = 80, autovacuum_vacuum_scale_factor = 0.02);
--> statement-breakpoint
ALTER TABLE "agent" SET (fillfactor = 85);
--> statement-breakpoint
ALTER TABLE "agent_sandbox" SET (fillfactor = 80);
--> statement-breakpoint
ALTER TABLE "device_agent_line" SET (fillfactor = 80);
--> statement-breakpoint
ALTER TABLE "inbox_item" SET (fillfactor = 85);
--> statement-breakpoint
ALTER TABLE "inbox_message" SET (fillfactor = 85);
--> statement-breakpoint
ALTER TABLE "automation_run" SET (fillfactor = 85);
