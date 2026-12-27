UPDATE "turns"
SET
	"status" = 'paused',
	"waits_until" = coalesce("waits_until", "lease_until"),
	"waits_on_device" = "waits_on_device" AND "waits_until" IS NULL
WHERE "status" IN ('queued', 'running')
	AND ("waits_until" IS NOT NULL OR ("waits_on_device" AND "lease_until" IS NOT NULL));
