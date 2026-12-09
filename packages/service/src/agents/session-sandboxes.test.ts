import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { agentSandboxRelease, recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { SANDBOX_STATUS, SandboxRegistry } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { ownDriveOf } from "./drive-era.js";
import { SANDBOX_RELEASE } from "./sandbox-release-bounds.js";
import { releaseUnusedSandboxes } from "./session-sandboxes.js";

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

  it.effect(
    "on a provider that keeps snapshots deletes the sandbox but keeps its own drive, which may still hold work never moved onto a disk",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
        const sandboxes = memorySandbox();
        sandboxes.stand({ name: NAME });
        sandboxes.state.volumes.add(ownDriveOf(NAME));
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
          { deleted: sandboxes.state.deleted, drives: [...sandboxes.state.volumes] },
          { deleted: [NAME], drives: [ownDriveOf(NAME)] },
        );
      }),
  );
});
