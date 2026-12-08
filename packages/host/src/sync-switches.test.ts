import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { CollectionsStore, KeepCollection, StoredKind } from "@repo/sync";
import { Effect } from "effect";
import { INBOX_SWITCHED, SWITCHED_STORED, syncSwitches } from "./sync-switches.js";

const KEPT: KeepCollection = (config) => config;

const INBOX: StoredKind = { name: "inboxThread", version: 1 };

it.effect("a family's kinds are kept on disk only once its switch is on at an open", () =>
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

      switches.opened({});
      assert.equal(collections()?.keep(SWITCHED_STORED.TASK_RECORD), undefined);
      assert.equal(collections()?.keep(INBOX), KEPT, "a kind of no family is kept as before");

      switches.opened({ [SYNC_FAMILY.TASKS.switch]: true });
      assert.equal(collections()?.keep(SWITCHED_STORED.TASK_RECORD), KEPT);
    }),
  ),
);

it.effect(
  "a store that keeps the Inbox on the switch keeps its kinds on disk only once sync-messages is on at an open",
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

        switches.opened({});
        const off = { kept: collections()?.keep(INBOX), keeps: switches.keeps(INBOX.name) };
        switches.opened({ [SYNC_FAMILY.MESSAGES.switch]: true });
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
