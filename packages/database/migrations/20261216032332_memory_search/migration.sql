ALTER TABLE "memory" ADD COLUMN "search" tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED;--> statement-breakpoint
CREATE INDEX "memory_search" ON "memory" USING gin ("search");