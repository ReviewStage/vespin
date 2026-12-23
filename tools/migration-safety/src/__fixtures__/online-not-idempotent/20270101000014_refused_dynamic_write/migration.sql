-- vespin:online task
DO $$ BEGIN EXECUTE 'UPDATE task SET size = size + 1'; END $$;
