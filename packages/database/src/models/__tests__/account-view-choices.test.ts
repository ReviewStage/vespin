import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { EMOJI_SKIN_TONE } from "@repo/features/emoji-model";
import { VIEW_CHOICE_KEY, type ViewChoiceKey } from "@repo/features/view-choice-wire";
import { MANAGER_SORT } from "@repo/features/workspace-managers-model";
import type { WireValue } from "@repo/wire";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import type { UserPreferencesJson } from "../../preferences-json.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, joinWorkspace, openAccount, openWorkspace } from "../../testing/index.js";
import { deleteWorkspaceViewChoices, writeViewChoice } from "../account-view-choices.js";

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
