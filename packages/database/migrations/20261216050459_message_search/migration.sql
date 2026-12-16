CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE OR REPLACE FUNCTION search_doc(t text) RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT to_tsvector('english', left(coalesce(t, ''), 100000)) $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION search_trigram(t text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT left(coalesce(t, ''), 100000) $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "task_search" ON "task" USING gin ((setweight(search_doc("name"), 'A') || setweight(search_doc("description"), 'B')));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "task_name_search_trigram" ON "task" USING gin (search_trigram("name") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "task_description_search_trigram" ON "task" USING gin (search_trigram("description") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_item_search" ON "inbox_item" USING gin (search_doc("title"));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_item_search_trigram" ON "inbox_item" USING gin (search_trigram("title") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_message_search" ON "inbox_message" USING gin (search_doc("text"));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inbox_message_search_trigram" ON "inbox_message" USING gin (search_trigram("text") gin_trgm_ops);
