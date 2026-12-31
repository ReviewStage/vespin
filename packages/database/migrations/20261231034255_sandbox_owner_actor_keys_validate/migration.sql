-- no-transaction
DROP INDEX CONCURRENTLY IF EXISTS "sandbox_owner_agent";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "sandbox_owner_agent" ON "sandbox_owner" ("agent_id") WHERE "agent_id" is not null;--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "sandbox_owner_user";--> statement-breakpoint
CREATE INDEX CONCURRENTLY "sandbox_owner_user" ON "sandbox_owner" ("user_id") WHERE "user_id" is not null;--> statement-breakpoint
DO $$
DECLARE
	last_name text := '';
	batch text[];
BEGIN
	LOOP
		SELECT array_agg(sandbox_name ORDER BY sandbox_name) INTO batch FROM (
			SELECT sandbox_name FROM "sandbox_owner" AS owner
			WHERE sandbox_name > last_name AND (
				(agent_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "agent" WHERE "agent".id = owner.agent_id))
				OR (user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "user" WHERE "user".id = owner.user_id))
			)
			ORDER BY sandbox_name LIMIT 1000 FOR UPDATE
		) AS picked;
		EXIT WHEN batch IS NULL;
		UPDATE "sandbox_owner" AS owner SET
			agent_id = (SELECT id FROM "agent" WHERE id = owner.agent_id),
			user_id = (SELECT id FROM "user" WHERE id = owner.user_id)
		WHERE sandbox_name = ANY(batch);
		last_name := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE "sandbox_owner" VALIDATE CONSTRAINT "sandbox_owner_agent_id_agent_id_fkey";--> statement-breakpoint
ALTER TABLE "sandbox_owner" VALIDATE CONSTRAINT "sandbox_owner_user_id_user_id_fkey";
