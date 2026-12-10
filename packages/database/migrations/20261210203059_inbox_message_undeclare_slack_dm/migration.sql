UPDATE "inbox_item" SET
	"status" = 'closed',
	"closed_reason" = 'Asks sent to Slack DMs were retired before this was answered.',
	"closed_by" = NULL,
	"settled_at" = now(),
	"updated_at" = now(),
	"open_ask_message_id" = NULL,
	"touched" = "touched" + 1
WHERE "status" = 'open' AND "open_ask_message_id" IN (
	SELECT "id" FROM "inbox_message" WHERE "slack_dm" IS NOT NULL AND "ask" ->> 'status' = 'open'
);
--> statement-breakpoint
UPDATE "inbox_message" SET "ask" = "ask" || jsonb_build_object(
	'status', 'withdrawn',
	'withdrawnReason', 'Asks sent to Slack DMs were retired before this was answered.',
	'withdrawnAt', (extract(epoch FROM now()) * 1000)::bigint
)
WHERE "slack_dm" IS NOT NULL AND "ask" ->> 'status' = 'open';
