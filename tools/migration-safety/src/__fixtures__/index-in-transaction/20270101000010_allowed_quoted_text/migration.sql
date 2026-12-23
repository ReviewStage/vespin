-- CREATE INDEX "a" ON "task" ("id");
SELECT 'it''s; CREATE INDEX a ON task (id);', E'\'; CREATE INDEX a ON task (id);';
DO $body$ BEGIN PERFORM $$; CREATE INDEX a ON task (id);$$; END $body$;
