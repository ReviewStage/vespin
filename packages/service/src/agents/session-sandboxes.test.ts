import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentSandboxRelease, recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { SANDBOX_STATUS, SandboxRegistry } from "@repo/sandbox";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { SANDBOX_RELEASE } from "./sandbox-release-bounds.js";
import { releaseUnusedSandboxes } from "./session-sandboxes.js";

const NAME = "unused-sandbox";

const USED_AT = new Date("2026-12-01T12:00:00Z");

const PAUSES = { keepsNoSnapshots: true, pauses: true } as const;

it.layer(getTestDB())("an unused sandbox's release", (it) => {
  it.effect.each([
    {
      agent: "a live agent's sandbox on a provider that pauses but keeps no snapshots",
      hooks: PAUSES,
      archived: false,
      left: { deleted: [], status: SANDBOX_STATUS.STOPPED },
    },
    {
      agent: "an archived agent's sandbox on a provider that pauses but keeps no snapshots",
      hooks: PAUSES,
      archived: true,
      left: { deleted: [NAME], status: undefined },
    },
    {
      agent: "a live agent's sandbox on a provider that keeps snapshots",
      hooks: {},
      archived: false,
      left: { deleted: [NAME], status: undefined },
    },
  ])("puts away $agent as the provider and the agent call for", ({ hooks, archived, left }) =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
      const sandboxes = memorySandbox(hooks);
      sandboxes.stand({ name: NAME });
      yield* recordAgentSandboxOpen(agentId, {
        at: USED_AT,
        writtenBefore: USED_AT,
        sandboxName: NAME,
      });

      if (archived) {
        yield* Database.use((db) =>
          db.update(agentTable).set({ archivedAt: USED_AT }).where(eq(agentTable.id, agentId)),
        );
      }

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
        { ...left, release: AGENT_SANDBOX_STATE.RELEASED },
      );
    }),
  );
});
