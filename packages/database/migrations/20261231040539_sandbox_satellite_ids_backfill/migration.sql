-- no-transaction
-- Fills 1,000 rows a commit, in key order. A second run takes up the rows still without an id.
DO $$
DECLARE
	target text[];
	last_key text;
BEGIN
	FOREACH target SLICE 1 IN ARRAY ARRAY[
		['agent_sandbox', 'sandbox_name', 'sandbox_name'],
		['agent_session_sandbox', 'session_id', 'instance_id'],
		['host_sandbox', 'name', 'name'],
		['sandbox_owner', 'sandbox_name', 'sandbox_name']
	] LOOP
		last_key := '';
		LOOP
			EXECUTE format(
				'WITH picked AS (
					SELECT %2$I AS key FROM %1$I WHERE %2$I > $1 AND sandbox_id IS NULL ORDER BY %2$I LIMIT 1000 FOR UPDATE
				), linked AS (
					UPDATE %1$I AS satellite SET sandbox_id = sandbox.id FROM picked, sandbox
					WHERE satellite.%2$I = picked.key AND sandbox.provider_ref = satellite.%3$I
				)
				SELECT max(key) FROM picked',
				target[1], target[2], target[3]
			) INTO last_key USING last_key;
			COMMIT;
			EXIT WHEN last_key IS NULL;
			PERFORM pg_sleep(0.1);
		END LOOP;
	END LOOP;
END $$;
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_sandbox_sandbox";
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "agent_sandbox_sandbox" ON "agent_sandbox" ("sandbox_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "agent_session_sandbox_sandbox";
--> statement-breakpoint
CREATE INDEX CONCURRENTLY "agent_session_sandbox_sandbox" ON "agent_session_sandbox" ("sandbox_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "host_sandbox_sandbox";
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "host_sandbox_sandbox" ON "host_sandbox" ("sandbox_id");
--> statement-breakpoint
DROP INDEX CONCURRENTLY IF EXISTS "sandbox_owner_sandbox";
--> statement-breakpoint
CREATE UNIQUE INDEX CONCURRENTLY "sandbox_owner_sandbox" ON "sandbox_owner" ("sandbox_id");
--> statement-breakpoint
ALTER TABLE "agent_sandbox" VALIDATE CONSTRAINT "agent_sandbox_sandbox_id_sandbox_id_fkey";
--> statement-breakpoint
ALTER TABLE "agent_session_sandbox" VALIDATE CONSTRAINT "agent_session_sandbox_sandbox_id_sandbox_id_fkey";
--> statement-breakpoint
ALTER TABLE "host_sandbox" VALIDATE CONSTRAINT "host_sandbox_sandbox_id_sandbox_id_fkey";
--> statement-breakpoint
ALTER TABLE "sandbox_owner" VALIDATE CONSTRAINT "sandbox_owner_sandbox_id_sandbox_id_fkey";
