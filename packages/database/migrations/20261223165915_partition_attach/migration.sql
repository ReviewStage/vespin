-- vespin:online claude_session_entries runner_line
-- Each table becomes the first partition of a new partitioned table, so no row is copied. Its partition ends at least
-- three days after this runs, rows keep landing in it until then, and it is named for the last day or month it holds.
-- Run this only once every instance queues runner lines without ON CONFLICT ("agent_id", "line_id").
-- If it is abandoned part way, drop both "_initial_until" constraints: they refuse writes once their date passes.
DO $$
DECLARE
	until timestamptz := (date_trunc('day', now() AT TIME ZONE 'UTC') + interval '4 days') AT TIME ZONE 'UTC';
BEGIN
	IF (SELECT relkind FROM pg_class WHERE oid = to_regclass('public.claude_session_entry')) = 'p' THEN RETURN; END IF;
	ALTER TABLE "claude_session_entries" DROP CONSTRAINT IF EXISTS "claude_session_entry_initial_until";
	EXECUTE format('ALTER TABLE "claude_session_entries" ADD CONSTRAINT "claude_session_entry_initial_until" CHECK ("created_at" < %L) NOT VALID', until);
END
$$;
--> statement-breakpoint
DO $$
BEGIN
	IF (SELECT relkind FROM pg_class WHERE oid = to_regclass('public.claude_session_entry')) = 'p' THEN RETURN; END IF;
	ALTER TABLE "claude_session_entries" VALIDATE CONSTRAINT "claude_session_entry_initial_until";
END
$$;
--> statement-breakpoint
DO $$
DECLARE
	until timestamptz;
	starts timestamptz;
BEGIN
	IF (SELECT relkind FROM pg_class WHERE oid = to_regclass('public.claude_session_entry')) = 'p' THEN RETURN; END IF;
	PERFORM set_config('lock_timeout', '500ms', true);
	LOCK TABLE "conversations", "claude_session_entries" IN ACCESS EXCLUSIVE MODE;
	SELECT substring(pg_get_constraintdef(oid) FROM '''([^'']+)''')::timestamptz INTO STRICT until
	FROM pg_constraint WHERE conrelid = '"claude_session_entries"'::regclass AND conname = 'claude_session_entry_initial_until' AND convalidated;
	DROP VIEW "claude_session_entry";
	DROP TRIGGER "claude_session_blob_refs_insert" ON "claude_session_entries";
	DROP TRIGGER "claude_session_blob_refs_update" ON "claude_session_entries";
	DROP TRIGGER "claude_session_blob_refs_delete" ON "claude_session_entries";
	ALTER TABLE "claude_session_entries" RENAME TO "claude_session_entry_initial";
	ALTER TABLE "claude_session_entry_initial" DROP CONSTRAINT "claude_session_entries_pkey";
	ALTER TABLE "claude_session_entry_initial" ADD PRIMARY KEY USING INDEX "claude_session_entry_initial_pkey";
	ALTER INDEX "claude_session_entries_key_idx" RENAME TO "claude_session_entry_initial_key_idx";
	ALTER INDEX "claude_session_entries_opens_idx" RENAME TO "claude_session_entry_initial_opens_idx";
	CREATE TABLE "claude_session_entry" (LIKE "claude_session_entry_initial" INCLUDING DEFAULTS) PARTITION BY RANGE ("created_at");
	ALTER SEQUENCE "claude_session_entries_id_seq" OWNED BY "claude_session_entry"."id";
	ALTER SEQUENCE "claude_session_entries_id_seq" RENAME TO "claude_session_entry_id_seq";
	ALTER TABLE "claude_session_entry" ADD CONSTRAINT "claude_session_entry_pkey" PRIMARY KEY ("id","created_at");
	CREATE INDEX "claude_session_entry_key_idx" ON "claude_session_entry" ("conversation_id","project_key","session_id","subpath","id");
	CREATE INDEX "claude_session_entry_opens_idx" ON "claude_session_entry" ("conversation_id","session_id") WHERE "opens";
	CREATE INDEX "claude_session_entry_blobs_idx" ON "claude_session_entry" ("id") WHERE "blob_keys" is not null;
	ALTER TABLE "claude_session_entry" ADD CONSTRAINT "claude_session_entries_conversation_id_conversations_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE;
	CREATE TRIGGER "claude_session_blob_refs_insert" AFTER INSERT ON "claude_session_entry" FOR EACH ROW
		WHEN (NEW."blob_keys" IS NOT NULL)
		EXECUTE FUNCTION "claude_session_blob_refs"();
	CREATE TRIGGER "claude_session_blob_refs_update" AFTER UPDATE OF "blob_keys" ON "claude_session_entry" FOR EACH ROW
		WHEN (OLD."blob_keys" IS DISTINCT FROM NEW."blob_keys")
		EXECUTE FUNCTION "claude_session_blob_refs"();
	CREATE TRIGGER "claude_session_blob_refs_delete" AFTER DELETE ON "claude_session_entry" FOR EACH ROW
		WHEN (OLD."blob_keys" IS NOT NULL)
		EXECUTE FUNCTION "claude_session_blob_refs"();
	EXECUTE format('ALTER TABLE "claude_session_entry" ATTACH PARTITION "claude_session_entry_initial" FOR VALUES FROM (MINVALUE) TO (%L)', until);
	ALTER TABLE "claude_session_entry_initial" DROP CONSTRAINT "claude_session_entry_initial_until";
	EXECUTE format('ALTER TABLE "claude_session_entry_initial" RENAME TO %I', 'claude_session_entry_' || to_char(until AT TIME ZONE 'UTC' - interval '1 day', 'YYYYMMDD'));
	FOR starts IN
		SELECT day AT TIME ZONE 'UTC' FROM generate_series(until AT TIME ZONE 'UTC', (now() AT TIME ZONE 'UTC') + interval '14 days', interval '1 day') AS day
	LOOP
		EXECUTE format(
			'CREATE TABLE %I PARTITION OF "claude_session_entry" FOR VALUES FROM (%L) TO (%L)',
			'claude_session_entry_' || to_char(starts AT TIME ZONE 'UTC', 'YYYYMMDD'),
			starts,
			(starts AT TIME ZONE 'UTC' + interval '1 day') AT TIME ZONE 'UTC'
		);
	END LOOP;
	CREATE VIEW "claude_session_entries" AS SELECT * FROM "claude_session_entry";
END
$$;
--> statement-breakpoint
DO $$
DECLARE
	until timestamptz := (date_trunc('month', now() AT TIME ZONE 'UTC' + interval '3 days') + interval '1 month') AT TIME ZONE 'UTC';
BEGIN
	IF (SELECT relkind FROM pg_class WHERE oid = to_regclass('public.runner_line')) = 'p' THEN RETURN; END IF;
	ALTER TABLE "runner_line" DROP CONSTRAINT IF EXISTS "runner_line_initial_until";
	EXECUTE format('ALTER TABLE "runner_line" ADD CONSTRAINT "runner_line_initial_until" CHECK ("created_at" < %L) NOT VALID', until);
END
$$;
--> statement-breakpoint
DO $$
BEGIN
	IF (SELECT relkind FROM pg_class WHERE oid = to_regclass('public.runner_line')) = 'p' THEN RETURN; END IF;
	ALTER TABLE "runner_line" VALIDATE CONSTRAINT "runner_line_initial_until";
END
$$;
--> statement-breakpoint
DO $$
DECLARE
	until timestamptz;
	starts timestamptz;
	next_seq bigint;
BEGIN
	IF (SELECT relkind FROM pg_class WHERE oid = to_regclass('public.runner_line')) = 'p' THEN RETURN; END IF;
	PERFORM set_config('lock_timeout', '500ms', true);
	LOCK TABLE "user", "agent", "runner_line" IN ACCESS EXCLUSIVE MODE;
	SELECT substring(pg_get_constraintdef(oid) FROM '''([^'']+)''')::timestamptz INTO STRICT until
	FROM pg_constraint WHERE conrelid = '"runner_line"'::regclass AND conname = 'runner_line_initial_until' AND convalidated;
	next_seq := nextval(pg_get_serial_sequence('runner_line', 'seq'));
	DROP TRIGGER "app_sync_update" ON "runner_line";
	DROP TRIGGER "app_sync_write" ON "runner_line";
	DROP TRIGGER "runner_line_blob_tombstone" ON "runner_line";
	DROP INDEX "runner_line_agent_line";
	ALTER TABLE "runner_line" ALTER COLUMN "seq" DROP IDENTITY;
	ALTER TABLE "runner_line" RENAME TO "runner_line_initial";
	ALTER TABLE "runner_line_initial" DROP CONSTRAINT "runner_line_pkey";
	ALTER TABLE "runner_line_initial" ADD PRIMARY KEY USING INDEX "runner_line_initial_pkey";
	ALTER INDEX "runner_line_agent_seq" RENAME TO "runner_line_initial_agent_seq";
	CREATE TABLE "runner_line" (LIKE "runner_line_initial" INCLUDING DEFAULTS) PARTITION BY RANGE ("created_at");
	EXECUTE format('ALTER TABLE "runner_line" ALTER COLUMN "seq" ADD GENERATED ALWAYS AS IDENTITY (SEQUENCE NAME "runner_line_seq_seq" START WITH %s)', next_seq);
	ALTER TABLE "runner_line" ADD CONSTRAINT "runner_line_pkey" PRIMARY KEY ("id","created_at");
	CREATE INDEX "runner_line_agent_seq" ON "runner_line" ("agent_id","seq");
	CREATE UNIQUE INDEX "runner_line_agent_line" ON "runner_line" ("agent_id","line_id","created_at") WHERE "line_id" is not null;
	ALTER TABLE "runner_line" ADD CONSTRAINT "runner_line_agent_id_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE CASCADE;
	ALTER TABLE "runner_line" ADD CONSTRAINT "runner_line_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
	CREATE TRIGGER "app_sync_write" AFTER INSERT OR DELETE ON "runner_line" FOR EACH ROW EXECUTE FUNCTION "app_sync_runner_line"();
	CREATE TRIGGER "app_sync_update" AFTER UPDATE ON "runner_line" FOR EACH ROW WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."agent_id" IS DISTINCT FROM NEW."agent_id" OR OLD."user_id" IS DISTINCT FROM NEW."user_id" OR OLD."seq" IS DISTINCT FROM NEW."seq" OR OLD."launch" IS DISTINCT FROM NEW."launch" OR OLD."text" IS DISTINCT FROM NEW."text" OR OLD."line_id" IS DISTINCT FROM NEW."line_id" OR OLD."created_at" IS DISTINCT FROM NEW."created_at" OR OLD."files" IS DISTINCT FROM NEW."files" OR OLD."handed" IS DISTINCT FROM NEW."handed") EXECUTE FUNCTION "app_sync_runner_line"();
	CREATE TRIGGER "runner_line_blob_tombstone" AFTER DELETE ON "runner_line" FOR EACH ROW
		WHEN (OLD."files" IS NOT NULL)
		EXECUTE FUNCTION "runner_line_blob_tombstone"();
	EXECUTE format('ALTER TABLE "runner_line" ATTACH PARTITION "runner_line_initial" FOR VALUES FROM (MINVALUE) TO (%L)', until);
	ALTER TABLE "runner_line_initial" DROP CONSTRAINT "runner_line_initial_until";
	EXECUTE format('ALTER TABLE "runner_line_initial" RENAME TO %I', 'runner_line_' || to_char(until AT TIME ZONE 'UTC' - interval '1 month', 'YYYYMMDD'));
	FOR starts IN
		SELECT day AT TIME ZONE 'UTC' FROM generate_series(until AT TIME ZONE 'UTC', (now() AT TIME ZONE 'UTC') + interval '2 months', interval '1 month') AS day
	LOOP
		EXECUTE format(
			'CREATE TABLE %I PARTITION OF "runner_line" FOR VALUES FROM (%L) TO (%L)',
			'runner_line_' || to_char(starts AT TIME ZONE 'UTC', 'YYYYMMDD'),
			starts,
			(starts AT TIME ZONE 'UTC' + interval '1 month') AT TIME ZONE 'UTC'
		);
	END LOOP;
END
$$;
