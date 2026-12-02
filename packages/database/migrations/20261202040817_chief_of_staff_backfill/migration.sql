-- Every member of every workspace who has no Chief of Staff there is made one, as `ensureChiefOfStaff` makes one: a blank
-- Manager on no task, owned by and serving that member, named Chief of Staff, on the member's default model where it is
-- Anthropic's or OpenAI's and still paid for, and on a connected provider's otherwise, on that model's harness and the member's
-- Default permissions, its conversation opened empty, and its face picked by the walk a new Manager's takes
-- (`manager-faces.ts`), in the order the members joined. It runs after the conversion (`chief_of_staff_conversion`), so a
-- member whose Manager was converted keeps it. Note that it only inserts, one member's two rows at a time, and takes no
-- lock past theirs; that a member a sign-up or a join made one for meanwhile is passed over by the unique index
-- (`agent_chief_of_staff`), its unused conversation taken back, so running it again makes nothing; and that a member whose
-- account or workspace is deleted while it runs is passed over.
DO $backfill$
DECLARE
	characters text[] := ARRAY['ghost', 'planet', 'cat', 'backpack', 'mug', 'speech-bubble'];
	colors text[] := ARRAY['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
	missing record;
	made_id uuid;
	opened_id uuid;
	seed int;
	step int;
	k int;
	candidate jsonb;
	picked jsonb;
	inserted int;
	chosen record;
	made_model text;
	made_effort text;
	made_runtime text;
	has_anthropic boolean;
	has_openai boolean;
BEGIN
	FOR missing IN
		SELECT "member"."user_id", "member"."organization_id" FROM "member"
		WHERE NOT EXISTS (
			SELECT 1 FROM "agent"
			WHERE "agent"."organization_id" = "member"."organization_id" AND "agent"."serves_user_id" = "member"."user_id"
				AND "agent"."manager_role" = 'chief_of_staff'
		)
		ORDER BY "member"."created_at", "member"."id"
	LOOP
		made_id := gen_random_uuid();
		-- The walk: every face, diagonal by diagonal, from the id's MD5 seed, taking the first no unarchived Manager of the workspace wears.
		seed := (('x' || substr(md5(made_id::text), 1, 8))::bit(32)::bigint % 54)::int;
		picked := NULL;
		FOR step IN 0..53 LOOP
			k := (seed + step) % 54;
			candidate := jsonb_build_object('character', characters[k % 6 + 1], 'color', colors[(k % 6 + k / 6) % 9 + 1]);
			IF NOT EXISTS (
				SELECT 1 FROM "agent"
				WHERE "organization_id" = missing."organization_id" AND "kind" = 'manager' AND "archived_at" IS NULL
					AND "face" ->> 'character' = candidate ->> 'character'
					AND (CASE WHEN "face" ->> 'color' = 'peach' THEN 'orange' ELSE "face" ->> 'color' END) = candidate ->> 'color'
			) THEN
				picked := candidate;
				EXIT;
			END IF;
		END LOOP;
		IF picked IS NULL THEN
			picked := jsonb_build_object('character', characters[seed % 6 + 1], 'color', colors[(seed % 6 + seed / 6) % 9 + 1]);
		END IF;
		-- Note that a member whose account or workspace a delete took since the loop read them fails a foreign key, and their
		-- rows alone are taken back, so the backfill goes on for the rest rather than failing the whole deploy's migration.
		BEGIN
			-- The member's own default where it is a model of Anthropic's or OpenAI's and a credential of theirs still pays for its
		-- provider, on that provider's harness; else OpenAI's own on Codex where only OpenAI is connected; else the app's default
		-- (`AGENT_DEFAULT_CHOICE`) on Claude Code, as `madeOn` picks, so no member is left on a harness they cannot run.
		SELECT "agent_model", "agent_effort" INTO chosen FROM "account_preference" WHERE "user_id" = missing."user_id";
		has_anthropic := EXISTS (SELECT 1 FROM "account_provider_key" WHERE "user_id" = missing."user_id" AND "provider" = 'anthropic');
		has_openai := EXISTS (SELECT 1 FROM "account_provider_key" WHERE "user_id" = missing."user_id" AND "provider" = 'openai');
		IF chosen."agent_model" LIKE 'anthropic/%' AND chosen."agent_effort" IS NOT NULL AND has_anthropic THEN
			made_model := chosen."agent_model"; made_effort := chosen."agent_effort"; made_runtime := 'claude_code';
		ELSIF chosen."agent_model" LIKE 'openai/%' AND chosen."agent_effort" IS NOT NULL AND has_openai THEN
			made_model := chosen."agent_model"; made_effort := chosen."agent_effort"; made_runtime := 'codex';
		ELSIF has_openai AND NOT has_anthropic THEN
			made_model := 'openai/gpt-6.1-sol'; made_effort := 'high'; made_runtime := 'codex';
		ELSE
			made_model := 'anthropic/claude-opus-5.5'; made_effort := 'high'; made_runtime := 'claude_code';
		END IF;
		INSERT INTO "conversations" ("user_id", "kind", "runtime") VALUES (missing."user_id", 'agent', made_runtime)
			RETURNING "id" INTO opened_id;
			INSERT INTO "agent" (
				"id", "user_id", "organization_id", "task_id", "conversation_id", "title", "idempotency_key", "model", "effort",
				"kind", "manager_role", "serves_user_id", "face", "permission_mode"
			) VALUES (
				made_id, missing."user_id", missing."organization_id", NULL, opened_id, 'Chief of Staff', gen_random_uuid()::text,
				made_model, made_effort, 'manager', 'chief_of_staff', missing."user_id", picked,
				-- The member's Default permissions, every one of which Claude Code and Codex take, and full access where they chose none.
				coalesce(
					(SELECT "agent_permission_mode" FROM "account_preference"
					WHERE "user_id" = missing."user_id" AND "agent_permission_mode" IN ('full_access', 'ask', 'auto')),
					'full_access'
				)
			)
			ON CONFLICT DO NOTHING;
			GET DIAGNOSTICS inserted = ROW_COUNT;
			IF inserted = 0 THEN
				DELETE FROM "conversations" WHERE "id" = opened_id;
			END IF;
		EXCEPTION WHEN foreign_key_violation THEN
			NULL;
		END;
	END LOOP;
END
$backfill$;
