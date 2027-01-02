-- A manager works across its workspace and has been made in no repository since December 2, 2026. This takes the
-- repositories off those made before then. The update comes first: "agent" keeps its old columns for now, and the
-- "agent_primary_repository" trigger would copy a repository left there back into "agent_repository".
UPDATE "agent" SET "repository" = NULL, "start_branch" = NULL, "branch" = NULL
WHERE "kind" = 'manager' AND num_nonnulls("repository", "start_branch", "branch") > 0;
--> statement-breakpoint
DELETE FROM "agent_repository" USING "agent"
WHERE "agent"."id" = "agent_repository"."agent_id" AND "agent"."kind" = 'manager';
