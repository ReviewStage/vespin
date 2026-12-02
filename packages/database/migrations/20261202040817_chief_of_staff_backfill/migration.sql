-- Every member of every workspace who has no Chief of Staff there is made one, as `ensureChiefOfStaff` makes one: a blank
-- Manager on no task, owned by and serving that member, named Chief of Staff, on the app's default model and effort
-- (`AGENT_DEFAULT_CHOICE`) and Claude Code, on the member's Default permissions, its conversation opened empty, and its face picked by the walk a new Manager's
-- takes (`manager-faces.ts`), in the order the members joined. It runs after the conversion (`chief_of_staff_conversion`),
-- so a member whose Manager was converted keeps it. Note that it only inserts, one member's two rows at a time, and takes
-- no lock past theirs, and that a member a sign-up or a join made one for meanwhile is passed over by the unique index
-- (`agent_chief_of_staff`), its unused conversation taken back, so running it again makes nothing, and a member whose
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
			INSERT INTO "conversations" ("user_id", "kind", "runtime") VALUES (missing."user_id", 'agent', 'claude_code')
			RETURNING "id" INTO opened_id;
			INSERT INTO "agent" (
				"id", "user_id", "organization_id", "task_id", "conversation_id", "title", "idempotency_key", "model", "effort",
				"kind", "manager_role", "serves_user_id", "face", "permission_mode"
			) VALUES (
				made_id, missing."user_id", missing."organization_id", NULL, opened_id, 'Chief of Staff', gen_random_uuid()::text,
				'anthropic/claude-opus-5.5', 'high', 'manager', 'chief_of_staff', missing."user_id", picked,
				-- The member's Default permissions, every one of which Claude Code takes, and full access where they chose none.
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
