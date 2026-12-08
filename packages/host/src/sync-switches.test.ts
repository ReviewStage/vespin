import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { CollectionsStore, KeepCollection, StoredKind } from "@repo/sync";
import { Effect } from "effect";
import { SWITCHED_STORED, syncSwitches } from "./sync-switches.js";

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
