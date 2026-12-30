import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import type { EntityPool } from "@repo/sync";
import { Effect, Fiber, Queue } from "effect";
import { afterEach, vi } from "vitest";
import { COMMENT_THREAD } from "./description-comment-reads.js";
import { firstOpenedWarmed } from "./first-opened.js";
import { MANAGER_THREAD } from "./manager-threads-pool.js";
import { MESSAGE } from "./messages-pool.js";
import { PAGE } from "./pages-kept.js";
import { REVISION } from "./revisions-kept.js";
import { AGENT, PLAN } from "./task-list-collections.js";
import { TASK_RECORD } from "./task-record-kept.js";
import { poolOn } from "./testing/pool-on-disk.js";
import { TURN } from "./turns-pool.js";

const LANDING = ["agent", "managerThread", "message", "taskRecord"];

const folder = Effect.provide(temporaryDirectoryScoped("first-opened-"), NodeFileSystem.layer);

afterEach(() => {
  vi.unstubAllGlobals();
});

function standing(pool: EntityPool): readonly string[] {
  const stands = {
    agent: pool.standing(AGENT),
    commentThread: pool.standing(COMMENT_THREAD),
    managerThread: pool.standing(MANAGER_THREAD),
    message: pool.standing(MESSAGE),
    page: pool.standing(PAGE),
    plan: pool.standing(PLAN),
    revision: pool.standing(REVISION),
    taskRecord: pool.standing(TASK_RECORD),
    turn: pool.standing(TURN),
  };

  return Object.entries(stands).flatMap(([name, stood]) => (stood === undefined ? [] : [name]));
}

it.effect(
  "warms the landing kinds at once and each detail kind on its own idle moment, unless one is opened first",
  () =>
    Effect.gen(function* () {
      const idles = yield* Queue.unbounded<() => void>();
      vi.stubGlobal("requestIdleCallback", (run: () => void) => Queue.offerUnsafe(idles, run));
      vi.stubGlobal("cancelIdleCallback", () => undefined);
      const { pool, close } = yield* poolOn(join(yield* folder, "collections.sqlite"));
      const warming = yield* Effect.forkChild(firstOpenedWarmed(pool));

      let idled = yield* Queue.take(idles);
      assert.deepEqual(standing(pool), LANDING);

      yield* pool.collection(REVISION);
      assert.deepEqual(standing(pool), [...LANDING, "revision"].sort());

      for (const warmed of [
        ["turn"],
        ["plan", "turn"],
        ["commentThread", "plan", "turn"],
        ["commentThread", "page", "plan", "turn"],
      ]) {
        idled();
        idled = yield* Queue.take(idles);
        assert.deepEqual(standing(pool), [...LANDING, "revision", ...warmed].sort());
      }

      idled();
      yield* Fiber.join(warming);
      yield* close;
    }),
);

it.effect("warms every kind where the platform has no idle callback", () =>
  Effect.gen(function* () {
    const { pool, close } = yield* poolOn(join(yield* folder, "collections.sqlite"));
    yield* firstOpenedWarmed(pool);
    assert.equal(standing(pool).length, 9);
    yield* close;
  }),
);
