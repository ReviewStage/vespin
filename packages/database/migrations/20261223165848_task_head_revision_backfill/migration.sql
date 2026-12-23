-- backfill: every task that has a description or a history points at its newest revision, and each agent edit stands on
-- the revision it was merged into. It ships after 20261223165344_task_head_revision is live, whose code writes both on
-- every save, so only what was last saved before then is filled here: a pointer that is still null, and an edit no
-- revision of its task holds. A save that commits meanwhile has set its own pointer, which the null check sees once the
-- row lock is its turn. Neither column is watched by Vespin Sync, so nothing is notified but the few inserted revisions.
SET LOCAL statement_timeout = '60s';
--> statement-breakpoint
-- A task made with text, and never saved since, before creation recorded a revision.
INSERT INTO "description_revision" ("task_id", "seq", "actor", "user_id", "agent_id", "description", "changes", "started_at", "at")
SELECT "id", 1, "creator_actor", CASE WHEN "creator_actor" = 'agent' THEN NULL ELSE "user_id" END, "creator_agent_id", "description", 0, "updated_at", "updated_at"
FROM "task"
WHERE "description" <> '' AND NOT EXISTS (SELECT 1 FROM "description_revision" WHERE "description_revision"."task_id" = "task"."id")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
WITH "pending" AS MATERIALIZED (
	SELECT "id" FROM "task"
	WHERE "head_seq" IS NULL AND EXISTS (SELECT 1 FROM "description_revision" WHERE "description_revision"."task_id" = "task"."id")
	ORDER BY "id" FOR NO KEY UPDATE
)
UPDATE "task" SET "head_seq" = (SELECT max("seq") FROM "description_revision" WHERE "description_revision"."task_id" = "task"."id")
FROM "pending"
WHERE "task"."id" = "pending"."id";
--> statement-breakpoint
-- A revision's "at" is stamped just after the edits its save took, so an edit belongs to the first revision last saved
-- at or after it; one that changed no words after the newest revision goes on the newest.
WITH "listed" AS (
	SELECT "task"."id" AS "task_id", "edits"."edit", "edits"."place",
		coalesce(
			(SELECT min("seq") FROM "description_revision"
				WHERE "description_revision"."task_id" = "task"."id" AND round(extract(epoch FROM "at") * 1000) >= ("edits"."edit" ->> 'at')::numeric),
			(SELECT max("seq") FROM "description_revision" WHERE "description_revision"."task_id" = "task"."id")
		) AS "seq"
	FROM "task" CROSS JOIN LATERAL jsonb_array_elements("task"."agent_edits") WITH ORDINALITY AS "edits"("edit", "place")
	WHERE NOT EXISTS (
		SELECT 1 FROM "description_revision" CROSS JOIN LATERAL jsonb_array_elements("description_revision"."agent_edits") AS "kept"("edit")
		WHERE "description_revision"."task_id" = "task"."id" AND "kept"."edit" = "edits"."edit"
	)
), "gathered" AS (
	SELECT "task_id", "seq", jsonb_agg("edit" ORDER BY "place") AS "edits" FROM "listed" WHERE "seq" IS NOT NULL GROUP BY "task_id", "seq"
)
UPDATE "description_revision" SET "agent_edits" = "gathered"."edits" || coalesce("description_revision"."agent_edits", '[]'::jsonb)
FROM "gathered"
WHERE "description_revision"."task_id" = "gathered"."task_id" AND "description_revision"."seq" = "gathered"."seq";
