-- vespin:online messages turns sandbox_owner
DO $$ BEGIN
  CREATE TABLE IF NOT EXISTS "_cleanup_stag_13207" (
    "table_name" text NOT NULL,
    "row_key" text NOT NULL,
    "column_name" text NOT NULL,
    "old_value" text NOT NULL,
    PRIMARY KEY ("table_name", "row_key", "column_name")
  );
END $$;--> statement-breakpoint
DO $$ DECLARE cleaned integer; BEGIN
  LOOP
    WITH orphan AS (
      SELECT x."id", x."awaits_turn_id" FROM "messages" x
      WHERE x."awaits_turn_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "turns" p WHERE p."id" = x."awaits_turn_id")
      LIMIT 500 FOR UPDATE OF x
    ), kept AS (
      INSERT INTO "_cleanup_stag_13207" ("table_name", "row_key", "column_name", "old_value")
      SELECT 'messages', "id"::text, 'awaits_turn_id', "awaits_turn_id"::text FROM orphan
    )
    UPDATE "messages" t SET "awaits_turn_id" = NULL FROM orphan WHERE t."id" = orphan."id";
    GET DIAGNOSTICS cleaned = ROW_COUNT;
    COMMIT;
    EXIT WHEN cleaned = 0;
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;--> statement-breakpoint
DO $$ DECLARE cleaned integer; BEGIN
  LOOP
    WITH orphan AS (
      SELECT x."id", x."sender_agent_id" FROM "messages" x
      WHERE x."sender_agent_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "agent" p WHERE p."id" = x."sender_agent_id")
      LIMIT 500 FOR UPDATE OF x
    ), kept AS (
      INSERT INTO "_cleanup_stag_13207" ("table_name", "row_key", "column_name", "old_value")
      SELECT 'messages', "id"::text, 'sender_agent_id', "sender_agent_id"::text FROM orphan
    )
    UPDATE "messages" t SET "sender_agent_id" = NULL FROM orphan WHERE t."id" = orphan."id";
    GET DIAGNOSTICS cleaned = ROW_COUNT;
    COMMIT;
    EXIT WHEN cleaned = 0;
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;--> statement-breakpoint
DO $$ DECLARE cleaned integer; BEGIN
  LOOP
    WITH orphan AS (
      SELECT x."id", x."sender_automation_id" FROM "messages" x
      WHERE x."sender_automation_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "automation" p WHERE p."id" = x."sender_automation_id")
      LIMIT 500 FOR UPDATE OF x
    ), kept AS (
      INSERT INTO "_cleanup_stag_13207" ("table_name", "row_key", "column_name", "old_value")
      SELECT 'messages', "id"::text, 'sender_automation_id', "sender_automation_id"::text FROM orphan
    )
    UPDATE "messages" t SET "sender_automation_id" = NULL FROM orphan WHERE t."id" = orphan."id";
    GET DIAGNOSTICS cleaned = ROW_COUNT;
    COMMIT;
    EXIT WHEN cleaned = 0;
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;--> statement-breakpoint
DO $$ DECLARE cleaned integer; BEGIN
  LOOP
    WITH orphan AS (
      SELECT x."id", x."cancel_requested_by" FROM "turns" x
      WHERE x."cancel_requested_by" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "agent" p WHERE p."id" = x."cancel_requested_by")
      LIMIT 500 FOR UPDATE OF x
    ), kept AS (
      INSERT INTO "_cleanup_stag_13207" ("table_name", "row_key", "column_name", "old_value")
      SELECT 'turns', "id"::text, 'cancel_requested_by', "cancel_requested_by"::text FROM orphan
    )
    UPDATE "turns" t SET "cancel_requested_by" = NULL FROM orphan WHERE t."id" = orphan."id";
    GET DIAGNOSTICS cleaned = ROW_COUNT;
    COMMIT;
    EXIT WHEN cleaned = 0;
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;--> statement-breakpoint
DO $$ DECLARE cleaned integer; BEGIN
  LOOP
    WITH orphan AS (
      SELECT x."sandbox_name", x."agent_id" FROM "sandbox_owner" x
      WHERE x."agent_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "agent" p WHERE p."id" = x."agent_id")
      LIMIT 500 FOR UPDATE OF x
    ), kept AS (
      INSERT INTO "_cleanup_stag_13207" ("table_name", "row_key", "column_name", "old_value")
      SELECT 'sandbox_owner', "sandbox_name"::text, 'agent_id', "agent_id"::text FROM orphan
    )
    UPDATE "sandbox_owner" t SET "agent_id" = NULL FROM orphan WHERE t."sandbox_name" = orphan."sandbox_name";
    GET DIAGNOSTICS cleaned = ROW_COUNT;
    COMMIT;
    EXIT WHEN cleaned = 0;
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;--> statement-breakpoint
DO $$ DECLARE cleaned integer; BEGIN
  LOOP
    WITH orphan AS (
      SELECT x."sandbox_name", x."user_id" FROM "sandbox_owner" x
      WHERE x."user_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "user" p WHERE p."id" = x."user_id")
      LIMIT 500 FOR UPDATE OF x
    ), kept AS (
      INSERT INTO "_cleanup_stag_13207" ("table_name", "row_key", "column_name", "old_value")
      SELECT 'sandbox_owner', "sandbox_name"::text, 'user_id', "user_id"::text FROM orphan
    )
    UPDATE "sandbox_owner" t SET "user_id" = NULL FROM orphan WHERE t."sandbox_name" = orphan."sandbox_name";
    GET DIAGNOSTICS cleaned = ROW_COUNT;
    COMMIT;
    EXIT WHEN cleaned = 0;
    PERFORM pg_sleep(0.1);
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_awaits_turn_id_turns_id_fkey";--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_agent_id_agent_id_fkey";--> statement-breakpoint
ALTER TABLE "messages" VALIDATE CONSTRAINT "messages_sender_automation_id_automation_id_fkey";--> statement-breakpoint
ALTER TABLE "turns" VALIDATE CONSTRAINT "turns_cancel_requested_by_agent_id_fkey";--> statement-breakpoint
ALTER TABLE "sandbox_owner" VALIDATE CONSTRAINT "sandbox_owner_agent_id_agent_id_fkey";--> statement-breakpoint
ALTER TABLE "sandbox_owner" VALIDATE CONSTRAINT "sandbox_owner_user_id_user_id_fkey";
