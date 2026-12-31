-- no-transaction
-- backfill: every task that has a description or a history points at its newest revision, and each agent edit stands on
-- the revision it was merged into. It ships after 20261231042311_task_head_revision is live, whose code writes both on
-- every save, so only what was last saved before then is filled here. Tasks are taken 100 at a time, locked as a save
-- locks them, task before revisions, and committed per batch. A task already filled is left as it is, so a run that
-- failed can start again from the top. Neither column is watched by Vespin Sync, so only an inserted revision notifies.
DO $$
DECLARE
	batch uuid[];
	last_id uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
	LOOP
		SELECT array_agg("id" ORDER BY "id") INTO batch FROM (
			SELECT "id" FROM "task"
			WHERE "id" > last_id AND (
				"agent_edits" <> '[]'::jsonb
				OR ("head_seq" IS NULL AND ("description" <> '' OR EXISTS (SELECT 1 FROM "description_revision" WHERE "description_revision"."task_id" = "task"."id")))
			)
			ORDER BY "id" LIMIT 100 FOR NO KEY UPDATE
		) AS "pending";
		EXIT WHEN batch IS NULL;
		last_id := batch[cardinality(batch)];

		-- A task made with text, and never saved since, before creation recorded a revision.
		INSERT INTO "description_revision" ("task_id", "seq", "actor", "user_id", "agent_id", "description", "changes", "started_at", "at")
		SELECT "id", 1, "creator_actor", CASE WHEN "creator_actor" = 'agent' THEN NULL ELSE "user_id" END, "creator_agent_id", "description", 0, "updated_at", "updated_at"
		FROM "task"
		WHERE "id" = ANY (batch) AND "description" <> ''
			AND NOT EXISTS (SELECT 1 FROM "description_revision" WHERE "description_revision"."task_id" = "task"."id");

		UPDATE "task" SET "head_seq" = "newest"."seq"
		FROM (
			SELECT "task_id", max("seq") AS "seq" FROM "description_revision" WHERE "task_id" = ANY (batch) GROUP BY "task_id"
		) AS "newest"
		WHERE "task"."id" = "newest"."task_id" AND "task"."head_seq" IS NULL;

		-- A revision's "at" is stamped just after the edits its save took, so an edit belongs to the first revision last
		-- saved at or after it; one that changed no words after the newest revision goes on the newest.
		WITH "listed" AS (
			SELECT "task"."id" AS "task_id", "edits"."edit", "edits"."place",
				coalesce(
					(SELECT min("seq") FROM "description_revision"
						WHERE "description_revision"."task_id" = "task"."id" AND round(extract(epoch FROM "at") * 1000) >= ("edits"."edit" ->> 'at')::numeric),
					"task"."head_seq"
				) AS "seq"
			FROM "task" CROSS JOIN LATERAL jsonb_array_elements("task"."agent_edits") WITH ORDINALITY AS "edits"("edit", "place")
			WHERE "task"."id" = ANY (batch) AND NOT EXISTS (
				SELECT 1 FROM "description_revision" CROSS JOIN LATERAL jsonb_array_elements("description_revision"."agent_edits") AS "kept"("edit")
				WHERE "description_revision"."task_id" = "task"."id" AND "kept"."edit" = "edits"."edit"
			)
		), "gathered" AS (
			SELECT "task_id", "seq", jsonb_agg("edit" ORDER BY "place") AS "edits" FROM "listed" WHERE "seq" IS NOT NULL GROUP BY "task_id", "seq"
		)
		UPDATE "description_revision" SET "agent_edits" = "gathered"."edits" || coalesce("description_revision"."agent_edits", '[]'::jsonb)
		FROM "gathered"
		WHERE "description_revision"."task_id" = "gathered"."task_id" AND "description_revision"."seq" = "gathered"."seq";

		COMMIT;
		PERFORM pg_sleep(0.05);
	END LOOP;
END
$$;
