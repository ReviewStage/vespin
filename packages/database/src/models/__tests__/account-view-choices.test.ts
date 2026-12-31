import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { EMOJI_SKIN_TONE } from "@repo/features/emoji-model";
import { VIEW_CHOICE_KEY, type ViewChoiceKey } from "@repo/features/view-choice-wire";
import { MANAGER_SORT } from "@repo/features/workspace-managers-model";
import type { WireValue } from "@repo/wire";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import type { UserPreferencesJson } from "../../preferences-json.js";
import { user } from "../../schemas/auth.js";
import {
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openAccount,
  openWorkspace,
} from "../../testing/index.js";
import { deleteWorkspaceViewChoices, writeViewChoice } from "../account-view-choices.js";

const MIGRATION = "20261231180258_account_view_choice_into_preferences";
const TONES = [{ emoji: "👋", tone: EMOJI_SKIN_TONE.MEDIUM }];

const write = (
  userId: string,
  organizationId: string | null,
  key: ViewChoiceKey,
  value: WireValue,
) =>
  Effect.gen(function* () {
    const id = randomUUID();

    const written = yield* writeViewChoice(yield* memberDb(userId), {
      id,
      key,
      organizationId,
      value,
    });

    return { id, txid: Option.getOrThrow(written).txid };
  });

const setPreferences = (userId: string, preferences: UserPreferencesJson) =>
  Database.use((db) => db.update(user).set({ preferences }).where(eq(user.id, userId)));

const preferencesOf = (userId: string) =>
  Effect.map(
    Database.use((db) =>
      db.select({ preferences: user.preferences }).from(user).where(eq(user.id, userId)),
    ),
    ([row]) => row?.preferences ?? assert.fail("no account"),
  );

it.layer(getTestDB())("the stored view choices", (it) => {
  it.effect("each write moves its own choice alone, and no other preference", () =>
    Effect.gen(function* () {
      const ada = yield* openAccount;
      const acme = yield* openWorkspace(ada);
      const updatedAt = DateTime.formatIso(yield* DateTime.now);
      yield* setPreferences(ada, { inbox: false });

      const tones = yield* write(ada, null, VIEW_CHOICE_KEY.EMOJI_TONES, TONES);
      const sort = yield* write(ada, acme, VIEW_CHOICE_KEY.MANAGER_SORT, MANAGER_SORT.NAME);
      yield* write(ada, acme, VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED, true);

      assert.ok(
        (yield* write(ada, acme, VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED, null)).txid !== undefined,
      );
      assert.equal(
        (yield* write(ada, acme, VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED, null)).txid,
        undefined,
        "a delete of nothing names no write to wait for",
      );
      assert.deepEqual(yield* preferencesOf(ada), {
        inbox: false,
        viewChoices: {
          account: { [VIEW_CHOICE_KEY.EMOJI_TONES]: { id: tones.id, value: TONES, updatedAt } },
          workspaces: {
            [acme]: {
              [VIEW_CHOICE_KEY.MANAGER_SORT]: {
                id: sort.id,
                value: MANAGER_SORT.NAME,
                updatedAt,
              },
            },
          },
        },
      });
    }),
  );

  it.effect("a workspace's go from every account that held one, and nothing else does", () =>
    Effect.gen(function* () {
      const [ada, grace, alan] = [yield* openAccount, yield* openAccount, yield* openAccount];
      const acme = yield* openWorkspace(ada);
      const beta = yield* openWorkspace(ada);
      yield* joinWorkspace(acme, grace);
      yield* setPreferences(ada, { inbox: false });
      yield* setPreferences(alan, { inbox: true });

      yield* write(ada, null, VIEW_CHOICE_KEY.EMOJI_TONES, TONES);
      yield* write(ada, acme, VIEW_CHOICE_KEY.MANAGER_SORT, MANAGER_SORT.NAME);
      yield* write(ada, beta, VIEW_CHOICE_KEY.MANAGER_SORT, MANAGER_SORT.CREATED);
      yield* write(grace, acme, VIEW_CHOICE_KEY.MANAGER_SORT, MANAGER_SORT.NAME);
      const before = yield* preferencesOf(ada);

      yield* deleteWorkspaceViewChoices(acme);

      assert.deepEqual(yield* preferencesOf(ada), {
        inbox: false,
        viewChoices: {
          account: before.viewChoices?.account,
          workspaces: { [beta]: before.viewChoices?.workspaces?.[beta] },
        },
      });
      assert.deepEqual(yield* preferencesOf(grace), { viewChoices: { workspaces: {} } });
      assert.deepEqual(yield* preferencesOf(alan), { inbox: true });
    }),
  );
});

it.layer(getTestDB())("the move of account_view_choice into preferences", (it) => {
  it.effect(
    "keeps every choice under its account and place and every other preference, and a second run changes nothing",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const [ada, grace, alan] = [yield* openAccount, yield* openAccount, yield* openAccount];
        const acme = yield* openWorkspace(ada);
        yield* joinWorkspace(acme, grace);
        yield* setPreferences(ada, { inbox: false });
        const [tones, sort, folded, graces] = Array.from({ length: 4 }, () => randomUUID());

        yield* sql`
          insert into account_view_choice (id, user_id, key, organization_id, value, updated_at) values
            (${tones}, ${ada}, 'emoji.tones', null, ${JSON.stringify(TONES)}::jsonb, '2026-12-30T07:08:09.123-05:00'),
            (${sort}, ${ada}, 'manager.sort', ${acme}, '"name"', '2026-12-30T12:00:00Z'),
            (${folded}, ${ada}, 'sidebar.pinned', ${acme}, 'false', '2026-12-30T12:00:00Z'),
            (${graces}, ${grace}, 'manager.sort', ${acme}, '"created"', '2026-12-30T12:00:00Z')`;

        const backfill =
          (yield* migrationStatements(MIGRATION)).at(-1) ?? assert.fail("no backfill");

        yield* sql.unsafe(backfill);

        const updatedAt = "2026-12-30T12:00:00.000Z";

        const moved = {
          inbox: false,
          viewChoices: {
            account: {
              "emoji.tones": { id: tones, value: TONES, updatedAt: "2026-12-30T12:08:09.123Z" },
            },
            workspaces: {
              [acme]: {
                "manager.sort": { id: sort, value: "name", updatedAt },
                "sidebar.pinned": { id: folded, value: false, updatedAt },
              },
            },
          },
        };

        assert.deepEqual(yield* preferencesOf(ada), moved);
        assert.deepEqual(yield* preferencesOf(grace), {
          viewChoices: {
            account: {},
            workspaces: { [acme]: { "manager.sort": { id: graces, value: "created", updatedAt } } },
          },
        });
        assert.deepEqual(yield* preferencesOf(alan), {});

        yield* deleteWorkspaceViewChoices(acme);
        yield* sql.unsafe(backfill);
        assert.deepEqual(yield* preferencesOf(ada), {
          ...moved,
          viewChoices: { ...moved.viewChoices, workspaces: {} },
        });
      }),
  );
});
