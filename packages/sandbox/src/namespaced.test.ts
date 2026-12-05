import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { namespacedSandbox } from "./namespaced.js";
import { EndedSessionsOnDelete, type SandboxService } from "./sandbox.js";
import { memorySandbox } from "./testing/memory-sandbox.js";
import { type SandboxSession, SESSION_END } from "./vocabulary.js";

const NAME = "agent-workspace-drive-fixture";

const ENDED: SandboxSession = {
  id: "sbs_fixture",
  sandboxName: undefined,
  ended: SESSION_END.STOPPED,
  status: "stopped",
  region: "iad1",
  vcpus: 2,
  memoryMb: 4096,
  createdAt: 0,
  startedAt: 0,
  stoppedAt: 1,
  durationMs: 1,
  activeCpuMs: 1,
  networkTransfer: undefined,
};

it.effect(
  "a delete under a namespace hands on its sessions by the name their owner was kept under",
  () =>
    Effect.gen(function* () {
      const beneath: SandboxService = {
        ...memorySandbox().service,
        delete: (name) =>
          Effect.gen(function* () {
            const hand = yield* EndedSessionsOnDelete;
            yield* hand([{ ...ENDED, sandboxName: name }]);
          }),
      };

      const handed: (string | undefined)[] = [];

      yield* namespacedSandbox(beneath, "pv000000-")
        .delete(NAME)
        .pipe(
          Effect.provideService(EndedSessionsOnDelete, (sessions) =>
            Effect.sync(() => handed.push(...sessions.map((session) => session.sandboxName))),
          ),
        );

      assert.deepEqual(handed, [NAME]);
    }),
);
