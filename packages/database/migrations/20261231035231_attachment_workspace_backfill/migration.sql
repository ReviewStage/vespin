-- no-transaction
-- Every writer already names the workspace, so what is null here is only what was kept before. Each file takes the
-- workspace of its conversation's agent, or of the parent conversation's agent for a worker's, else of the manager
-- whose background it is, else its task's. Each batch commits, so a write waits for one batch at most, and a rerun
-- goes on from what is still null. Each row is also a sync log row: the pause keeps one read of the log under its
-- 5,000-row limit.
DO $$
DECLARE
	filled int;
BEGIN
	LOOP
		WITH "batch" AS MATERIALIZED (
			SELECT "unowned"."id", coalesce("agent"."organization_id", "manager"."organization_id", "task"."organization_id") AS "organization_id"
			FROM "attachment" AS "unowned"
			LEFT JOIN "conversations" ON "conversations"."id" = "unowned"."conversation_id"
			LEFT JOIN "agent" ON "agent"."conversation_id" = coalesce("conversations"."parent_conversation_id", "conversations"."id")
			LEFT JOIN "agent" AS "manager" ON "manager"."id" = "unowned"."background_manager_id"
			LEFT JOIN "task" ON "task"."id" = "unowned"."task_id"
			WHERE "unowned"."organization_id" IS NULL
				AND coalesce("agent"."organization_id", "manager"."organization_id", "task"."organization_id") IS NOT NULL
			LIMIT 1000
			FOR UPDATE OF "unowned" SKIP LOCKED
		)
		UPDATE "attachment" SET "organization_id" = "batch"."organization_id"
		FROM "batch"
		WHERE "batch"."id" = "attachment"."id";
		GET DIAGNOSTICS filled = ROW_COUNT;
		COMMIT;
		EXIT WHEN filled = 0;
		PERFORM pg_sleep(0.5);
	END LOOP;

	IF EXISTS (SELECT 1 FROM "attachment" WHERE "organization_id" IS NULL) THEN
		RAISE EXCEPTION 'attachment rows still have no organization_id';
	END IF;
END
$$;
