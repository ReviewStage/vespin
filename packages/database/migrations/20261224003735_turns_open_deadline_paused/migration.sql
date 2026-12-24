DROP INDEX "turns_open_deadline";--> statement-breakpoint
CREATE INDEX "turns_open_deadline" ON "turns" ("lease_until") WHERE "status" in ('queued', 'running', 'paused');