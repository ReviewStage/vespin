-- vespin:online agent
DO $$
DECLARE
	last_id uuid := '00000000-0000-0000-0000-000000000000';
	batch uuid[];
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "agent"
			WHERE "id" > last_id AND "repository" IS NOT NULL AND "repository_id" IS NULL
			ORDER BY "id" LIMIT 500 FOR NO KEY UPDATE
		) AS "picked";
		EXIT WHEN batch IS NULL;
		UPDATE "agent" SET "repository_id" = "named"."id"
		FROM (
			SELECT DISTINCT ON (lower("full_name")) lower("full_name") AS "name", "id"
			FROM "github_repository"
			ORDER BY lower("full_name"), "github_updated_at" DESC, "id" DESC
		) AS "named"
		WHERE "agent"."id" = ANY(batch) AND lower("agent"."repository") = "named"."name";
		last_id := batch[cardinality(batch)];
		COMMIT;
		PERFORM pg_sleep(0.1);
	END LOOP;
END $$;
