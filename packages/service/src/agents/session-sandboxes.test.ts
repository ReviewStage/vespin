import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { agentSandboxRelease, recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { SANDBOX_STATUS, SandboxRegistry } from "@repo/sandbox";
import { MEMORY_CALL, memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { SANDBOX_RELEASE } from "./sandbox-release-bounds.js";
import {
  releaseUnusedSandboxes,
  SessionSandboxes,
  sessionSandboxesLayer,
} from "./session-sandboxes.js";

const NAME = "unused-sandbox";

const USED_AT = new Date("2026-12-01T12:00:00Z");

it.layer(getTestDB())("an unused sandbox's release", (it) => {
  it.effect(
    "on a provider that pauses but keeps no snapshots pauses the sandbox and never deletes it",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
        const sandboxes = memorySandbox({ keepsNoSnapshots: true, pauses: true });
        sandboxes.stand({ name: NAME });
        yield* recordAgentSandboxOpen(agentId, {
          at: USED_AT,
          writtenBefore: USED_AT,
          sandboxName: NAME,
        });

        const now = USED_AT.getTime() + Duration.toMillis(SANDBOX_RELEASE.UNUSED_FOR) + 1;
        yield* TestClock.setTime(now);

        yield* releaseUnusedSandboxes(now).pipe(
          Effect.provideService(SandboxRegistry, sandboxes.registry),
        );

        assert.deepEqual(
          {
            deleted: sandboxes.state.deleted,
            status: sandboxes.state.sandboxes.get(NAME)?.status,
            release: Option.getOrThrow(yield* agentSandboxRelease(NAME)).state,
          },
          {
            deleted: [],
            status: SANDBOX_STATUS.STOPPED,
            release: AGENT_SANDBOX_STATE.RELEASED,
          },
        );
      }),
  );
});

it.effect(
  "a deleted workspace's sandbox its provider refuses to delete fails, and its saved snapshot is still deleted",
  () =>
    Effect.gen(function* () {
      const sandboxes = memorySandbox({
        refuse: (call) =>
          call === MEMORY_CALL.DESTROY ? { status: 500, message: "try later" } : undefined,
      });

      sandboxes.stand({ name: NAME });
      const savedAs = yield* sandboxes.service.snapshot(NAME);

      const failure = yield* Effect.flip(
        SessionSandboxes.use((each) =>
          each.deleteFor({
            sessionId: "wrun_fixture",
            provider: SANDBOX_PROVIDER.VERCEL,
            instanceId: NAME,
            savedAs,
          }),
        ).pipe(
          Effect.provide(sessionSandboxesLayer),
          Effect.provideService(SandboxRegistry, sandboxes.registry),
        ),
      );

      assert.equal(failure._tag, "SandboxUnavailable");
      assert.deepEqual([...sandboxes.state.goneSnapshots], [savedAs]);
    }),
);
