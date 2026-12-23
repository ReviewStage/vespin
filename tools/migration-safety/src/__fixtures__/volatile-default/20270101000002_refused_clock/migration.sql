ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "seen_at" timestamptz NOT NULL DEFAULT clock_timestamp();
