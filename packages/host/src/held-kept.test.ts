// held-kept.test.ts -- the held reads' kept answers on the account's real local database: an answer past the bound lets go of the one kept before it.
import assert from "node:assert/strict";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect, Layer } from "effect";
import { HELD_KEPT_CHARACTERS_EACH, localHeldKept } from "./held-kept.js";
import { openLocalDatabase } from "./local-database.js";
import { nodeSqliteDriverLayer } from "./node/index.js";

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

const NAME = { read: "managerThreads", version: 1, key: "user-dana" };

/** One answer kept per read, each at most a kept answer's room. */
const BOUND = { entries: 1, characters: HELD_KEPT_CHARACTERS_EACH };

it.effect(
  "an answer too large to keep lets go of the answer kept before it, so a launch never draws what the service has since replaced",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* temporaryDirectoryScoped();
        const store = localHeldKept(yield* openLocalDatabase(root, "account-1"));

        yield* store.kept(NAME, '{"threads":[]}', BOUND);
        assert.equal(yield* store.loaded(NAME), '{"threads":[]}');

        yield* store.kept(NAME, `"${"x".repeat(HELD_KEPT_CHARACTERS_EACH)}"`, BOUND);
        assert.equal(yield* store.loaded(NAME), undefined);
      }),
    ).pipe(Effect.provide(platform)),
);
