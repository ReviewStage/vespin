// page-versions-kept.test.ts -- a page read once opens from the account's disk after a launch, never asking the service for the version it kept through its task.
import assert from "node:assert/strict";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { TasksPageAnswer } from "@repo/features/tasks-view";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Deferred, Effect, Fiber, Layer } from "effect";
import { localHeldKept } from "./held-kept.js";
import { openLocalDatabase } from "./local-database.js";
import { nodeSqliteDriverLayer } from "./node/index.js";
import { pageVersionsKept } from "./page-versions-kept.js";

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

const PAGE_ID = "0b6f9c1e-3f0a-4c4e-9d55-6f3a1c2b7e10";

const ASKED = { taskId: "task-1", pageId: PAGE_ID };

function versionOf(version: number): TasksPageAnswer {
  return {
    page: { id: PAGE_ID, title: "Plan", version, at: 1, html: `<p>version ${String(version)}</p>` },
  };
}

it.effect(
  "a page read once opens from the disk after a launch at the version it kept, and reads the service for any other",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const root = yield* temporaryDirectoryScoped();
        const asks: number[] = [];

        const served = (version: number) =>
          Effect.sync(() => {
            asks.push(version);

            return versionOf(version);
          });

        const before = pageVersionsKept(
          localHeldKept(yield* openLocalDatabase(root, "account-1")),
          () => true,
        );

        yield* before.read(ASKED, undefined, served(2));

        const after = pageVersionsKept(
          localHeldKept(yield* openLocalDatabase(root, "account-1")),
          () => true,
        );

        assert.deepEqual(yield* after.read(ASKED, 2, served(2)), versionOf(2));
        assert.deepEqual(yield* after.read(ASKED, 3, served(3)), versionOf(3));
        // A read of version 2 asked before version 3 was opened from the disk, but landing after it, leaves version 3 kept.
        const late = yield* Deferred.make<void>();

        const lateRead = yield* Effect.forkChild(
          after.read(ASKED, 2, Effect.andThen(Deferred.await(late), served(2))),
        );

        yield* Effect.yieldNow;
        assert.deepEqual(yield* after.read(ASKED, 3, served(3)), versionOf(3));
        yield* Deferred.succeed(late, undefined);
        yield* Fiber.join(lateRead);
        assert.deepEqual(yield* after.read(ASKED, 3, served(3)), versionOf(3));
        // An ask through another task asks the service.
        yield* after.read({ ...ASKED, taskId: "task-2" }, 3, served(3));
        assert.deepEqual(asks, [2, 3, 2, 3]);
      }),
    ).pipe(Effect.provide(platform)),
);
