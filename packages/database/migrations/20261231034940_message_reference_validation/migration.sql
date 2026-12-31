-- no-transaction
CREATE TABLE IF NOT EXISTS "_cleanup_stag_19483" (
	"message_id" uuid NOT NULL,
	"column_name" text NOT NULL,
	"old_value" uuid NOT NULL,
	PRIMARY KEY ("message_id", "column_name")
);
--> statement-breakpoint
DO $$
DECLARE
	cleaned int;
BEGIN
	LOOP
		WITH orphan AS (
			SELECT line."id", line."awaits_turn_id" AS old_value FROM "messages" line
			WHERE line."awaits_turn_id" IS NOT NULL
				AND NOT EXISTS (SELECT 1 FROM "turns" parent WHERE parent."id" = line."awaits_turn_id")
			LIMIT 500 FOR UPDATE OF line
		), kept AS (
			INSERT INTO "_cleanup_stag_19483" ("message_id", "column_name", "old_value")
			SELECT "id", 'awaits_turn_id', old_value FROM orphan
		)
		UPDATE "messages" line SET "awaits_turn_id" = NULL FROM orphan WHERE line."id" = orphan."id";
		GET DIAGNOSTICS cleaned = ROW_COUNT;
		COMMIT;
		EXIT WHEN cleaned = 0;
	END LOOP;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
	cleaned int;
BEGIN
	LOOP
		WITH orphan AS (
			SELECT line."id", line."sender_agent_id" AS old_value FROM "messages" line
			WHERE line."sender_agent_id" IS NOT NULL
				AND NOT EXISTS (SELECT 1 FROM "agent" parent WHERE parent."id" = line."sender_agent_id")
			LIMIT 500 FOR UPDATE OF line
		), kept AS (
			INSERT INTO "_cleanup_stag_19483" ("message_id", "column_name", "old_value")
			SELECT "id", 'sender_agent_id', old_value FROM orphan
		)
		UPDATE "messages" line SET "sender_agent_id" = NULL FROM orphan WHERE line."id" = orphan."id";
		GET DIAGNOSTICS cleaned = ROW_COUNT;
		COMMIT;
		EXIT WHEN cleaned = 0;
	END LOOP;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
	cleaned int;
BEGIN
	LOOP
		WITH orphan AS (
			SELECT line."id", line."sender_automation_id" AS old_value FROM "messages" line
			WHERE line."sender_automation_id" IS NOT NULL
				AND NOT EXISTS (SELECT 1 FROM "automation" parent WHERE parent."id" = line."sender_automation_id")
			LIMIT 500 FOR UPDATE OF line
		), kept AS (
			INSERT INTO "_cleanup_stag_19483" ("message_id", "column_name", "old_value")
			SELECT "id", 'sender_automation_id', old_value FROM orphan
		)
		UPDATE "messages" line SET "sender_automation_id" = NULL FROM orphan WHERE line."id" = orphan."id";
		GET DIAGNOSTICS cleaned = ROW_COUNT;
		COMMIT;
		EXIT WHEN cleaned = 0;
	END LOOP;
END
$$;
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_awaits_turn_id_turns_id_fkey";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_agent_id_agent_id_fkey";
--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_automation_id_automation_id_fkey";
