DROP INDEX "turns_open_deadline";
--> statement-breakpoint
CREATE INDEX "turns_open_deadline" ON "turns" ("lease_until") WHERE "status" in ('queued', 'running', 'paused');
--> statement-breakpoint
UPDATE "turns"
SET "status" = 'paused', "waits_until" = coalesce("waits_until", "lease_until")
WHERE "status" IN ('queued', 'running')
	AND ("waits_until" IS NOT NULL OR ("waits_on_device" AND "lease_until" IS NOT NULL));
