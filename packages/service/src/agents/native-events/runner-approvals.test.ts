import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { cutInput } from "@repo/agent-runner/approvals";
import { APPROVAL_INPUT, RUNNER_EVENT } from "@repo/agent-runner/protocol";
import { listPendingApprovals } from "@repo/database/models/agent-approvals";
import { getTestDB } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { Clock, Effect, Layer } from "effect";
import { fakeAgentSessions, messagedAgent } from "../../testing/agents-app-support.js";
import { landApprovalEvent } from "./runner-approvals.js";

/**
 * An approval's input is cut to `APPROVAL_INPUT.TEXT_MAX` by the runner and
 * again by the service; both keep an emoji whole, so the two agree.
 * Synthetic accounts and calls; the store is PGlite.
 */

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

it.layer(SUITE)("an approval's over-long input", (it) => {
  it.effect(
    "is cut to the same string by the runner and the service, an emoji at the cut left whole",
    () =>
      Effect.gen(function* () {
        const started = yield* messagedAgent(fakeAgentSessions(), undefined);
        const filler = "x".repeat(APPROVAL_INPUT.TEXT_MAX - 2);
        // The emoji's two UTF-16 units straddle the cut, which falls after TEXT_MAX - 1 units.
        const command = `${filler}😀${"y".repeat(50)}`;
        const requestId = "req-emoji";

        yield* landApprovalEvent(
          started.target.conversationId,
          started.turnId,
          {
            type: RUNNER_EVENT.APPROVAL_REQUESTED,
            requestId,
            toolUseId: `toolu_${requestId}`,
            toolName: "Bash",
            title: "Run it?",
            input: { command },
          },
          yield* Clock.currentTimeMillis,
        );

        const pending = yield* listPendingApprovals(started.owner, started.agent.id);
        const kept = pending.find((each) => each.requestId === requestId);

        assert.deepEqual(cutInput({ command }), { command: `${filler}…` });
        assert.deepEqual(kept?.ask.input, { command: `${filler}…` });
      }),
  );
});
