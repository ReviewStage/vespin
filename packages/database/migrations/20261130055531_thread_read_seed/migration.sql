-- A Manager chat thread is read by its member's own mark alone (`thread_read`), no longer through their mark of
-- the whole chat (`agent_read`). So that no thread reads unread for that alone, every thread a member is in
-- with no instant of its own is given their instant of the whole chat as it stands now, which is what the
-- old rule read it through. A thread a member is in is the one `threadsMemberIsIn` names
-- (`packages/service/src/inbox/manager-threads.ts`), spelled here for every member at once, as it stood when this
-- was written: a root of a Manager's chat with a reply, or keyed by an Inbox item of its Manager; of a Manager
-- the member reaches (`agentVisibleTo`); which they wrote the root or a reply of, are mentioned in by their person
-- link, or are asked by or answered an Inbox item keyed by one of its messages. A member who never read the
-- whole chat has no instant to give, and read the thread as unread before as after, so is given none. A mark
-- standing is left as it is, its flag and reminder too, but for one with no instant, a reminder set on a thread
-- never looked at on its own, which is given the chat's. A thread made after this reads unread from its replies
-- until it is opened or its Inbox card is viewed. A second run writes nothing.
INSERT INTO "thread_read" ("user_id", "agent_id", "thread_kind", "thread_id", "read_through")
SELECT
	"reader"."user_id",
	"thread_root_message"."agent_id",
	'manager_chat',
	"thread_root_message"."id",
	"agent_read"."read_through"
FROM "manager_chat_message" "thread_root_message"
LEFT JOIN "manager_chat_message" "thread_reply"
	ON "thread_reply"."agent_id" = "thread_root_message"."agent_id"
	AND "thread_reply"."thread_root" = "thread_root_message"."id"
INNER JOIN "agent" ON "agent"."id" = "thread_root_message"."agent_id"
INNER JOIN "member" "reader" ON "reader"."organization_id" = "agent"."organization_id"
INNER JOIN "agent_read"
	ON "agent_read"."user_id" = "reader"."user_id"
	AND "agent_read"."agent_id" = "thread_root_message"."agent_id"
WHERE "thread_root_message"."thread_root" IS NULL
	AND "agent"."kind" = 'manager'
	-- The member sees the agent as its GitHub access allows, and its task too where it stands on one.
	AND (
		"agent"."github_access" = 'app'
		OR "agent"."user_id" = "reader"."user_id"
		OR EXISTS (
			SELECT 1 FROM "github_repository_read"
			INNER JOIN "github_personal_token" ON "github_personal_token"."user_id" = "github_repository_read"."user_id"
			WHERE "github_repository_read"."user_id" = "reader"."user_id"
				AND "github_repository_read"."repository" = lower("agent"."repository")
				AND "github_repository_read"."readable" = true
				AND "github_personal_token"."status" = 'verified'
		)
	)
	AND (
		"agent"."task_id" IS NULL
		OR EXISTS (
			SELECT 1 FROM "task"
			WHERE "task"."id" = "agent"."task_id"
				AND EXISTS (
					SELECT 1 FROM "member"
					WHERE "member"."user_id" = "reader"."user_id" AND "member"."organization_id" = "task"."organization_id"
				)
				AND (
					"task"."github_access" = 'app'
					OR "task"."user_id" = "reader"."user_id"
					OR EXISTS (
						SELECT 1 FROM "github_repository_read"
						INNER JOIN "github_personal_token" ON "github_personal_token"."user_id" = "github_repository_read"."user_id"
						WHERE "github_repository_read"."user_id" = "reader"."user_id"
							AND "github_repository_read"."repository" = lower("task"."repository")
							AND "github_repository_read"."readable" = true
							AND "github_personal_token"."status" = 'verified'
					)
				)
		)
	)
GROUP BY "reader"."user_id", "thread_root_message"."agent_id", "thread_root_message"."id", "agent"."id", "agent_read"."read_through"
HAVING (
		count("thread_reply"."seq") > 0
		OR EXISTS (
			SELECT 1 FROM "inbox_item"
			WHERE "inbox_item"."agent_id" = "thread_root_message"."agent_id" AND "inbox_item"."key" = "thread_root_message"."id"
		)
	)
	AND (
		"thread_root_message"."author_user_id" = "reader"."user_id"
		OR bool_or("thread_reply"."author_user_id" = "reader"."user_id")
		OR strpos("thread_root_message"."text", '/person/' || "reader"."user_id" || ')') > 0
		OR bool_or(strpos("thread_reply"."text", '/person/' || "reader"."user_id" || ')') > 0)
		OR EXISTS (
			SELECT 1 FROM "inbox_item"
			WHERE "inbox_item"."agent_id" = "thread_root_message"."agent_id"
				AND "inbox_item"."key" = "thread_root_message"."id"
				AND (
					coalesce(
						(SELECT "member"."user_id" FROM "member" WHERE "member"."organization_id" = "inbox_item"."organization_id" AND "member"."user_id" = "inbox_item"."addressee_id"),
						(SELECT "task"."assignee_id" FROM "task" INNER JOIN "member" ON "member"."organization_id" = "task"."organization_id" AND "member"."user_id" = "task"."assignee_id" WHERE "task"."id" = "inbox_item"."task_id"),
						"inbox_item"."user_id"
					) = "reader"."user_id"
					OR "inbox_item"."answered_by" = "reader"."user_id"
				)
		)
		OR bool_or(EXISTS (
			SELECT 1 FROM "inbox_item"
			WHERE "inbox_item"."agent_id" = "thread_root_message"."agent_id"
				AND "inbox_item"."key" = "thread_reply"."id"
				AND (
					coalesce(
						(SELECT "member"."user_id" FROM "member" WHERE "member"."organization_id" = "inbox_item"."organization_id" AND "member"."user_id" = "inbox_item"."addressee_id"),
						(SELECT "task"."assignee_id" FROM "task" INNER JOIN "member" ON "member"."organization_id" = "task"."organization_id" AND "member"."user_id" = "task"."assignee_id" WHERE "task"."id" = "inbox_item"."task_id"),
						"inbox_item"."user_id"
					) = "reader"."user_id"
					OR "inbox_item"."answered_by" = "reader"."user_id"
				)
		))
	)
ON CONFLICT ("user_id", "agent_id", "thread_kind", "thread_id") DO UPDATE
	SET "read_through" = excluded."read_through"
	WHERE "thread_read"."read_through" IS NULL;
