INSERT INTO "task_read" ("user_id", "task_id", "read_through")
SELECT m."user_id", t."id", t."read_through"
FROM "task" t
JOIN "member" m ON m."organization_id" = t."organization_id"
WHERE t."read_through" IS NOT NULL
ON CONFLICT ("user_id", "task_id") DO UPDATE SET "read_through" = excluded."read_through"
WHERE "task_read"."read_through" IS NULL;
