import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SYNC_FAMILY, SYNC_SWITCHES } from "@repo/features/sync-families";
import type { CollectionsStore, KeepCollection, StoredKind } from "@repo/sync";
import { Effect } from "effect";
import { INBOX_SWITCHED, SWITCHED_STORED, syncSwitches } from "./sync-switches.js";

const KEPT: KeepCollection = (config) => config;

const INBOX: StoredKind = { name: "inboxThread", version: 1 };

it.effect("a family's kinds are kept on disk unless its switch is off at an open", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const switches = syncSwitches();

      const opened: CollectionsStore = {
        keep: () => KEPT,
        scope: yield* Effect.scope,
        heldRows: undefined,
      };

      const collections = switches.kept({ collections: () => opened }).collections;
      assert.ok(collections !== undefined);

      switches.opened({ [SYNC_FAMILY.TASKS.switch]: false });
      assert.equal(collections()?.keep(SWITCHED_STORED.TASK_RECORD), undefined);
      assert.equal(collections()?.keep(INBOX), KEPT, "a kind of no family is kept as before");

      switches.opened({});
      assert.equal(collections()?.keep(SWITCHED_STORED.TASK_RECORD), KEPT, "no choice is on");
      assert.deepEqual(switches.applied(), SYNC_SWITCHES);
    }),
  ),
);

it.effect(
  "a store that keeps the Inbox on the switch keeps its kinds on disk unless sync-messages is off at an open",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const switches = syncSwitches(INBOX_SWITCHED);

        const opened: CollectionsStore = {
          keep: () => KEPT,
          scope: yield* Effect.scope,
          heldRows: undefined,
        };

        const collections = switches.kept({ collections: () => opened }).collections;
        assert.ok(collections !== undefined);

        switches.opened({ [SYNC_FAMILY.MESSAGES.switch]: false });
        const off = { kept: collections()?.keep(INBOX), keeps: switches.keeps(INBOX.name) };
        switches.opened({});
        const on = { kept: collections()?.keep(INBOX), keeps: switches.keeps(INBOX.name) };

        assert.deepEqual(
          { off, on },
          {
            off: { kept: undefined, keeps: false },
            on: { kept: KEPT, keeps: true },
          },
        );
      }),
    ),
);
