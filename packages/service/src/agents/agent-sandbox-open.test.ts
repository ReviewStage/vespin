import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { Effect } from "effect";
import { agentSandboxOf, recordedSandboxName } from "./agent-sandbox-open.js";

it.layer(getTestDB())("an agent's sandbox looked up by its session", (it) => {
  it.effect(
    "one made before its instance was recorded is found under the name it was made with, and recorded",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
        const sessionId = `wrun_${randomUUID()}`;
        const digest = createHash("sha256").update(sessionId).digest("hex");
        const name = `agent-sandbox-${digest.slice(0, 32)}`;
        const sandboxes = memorySandbox();
        sandboxes.stand({ name, tags: { sessionId, agentId } });

        const found = yield* agentSandboxOf(sandboxes.service, sessionId);

        assert.equal(found?.name, name);
        assert.equal(yield* recordedSandboxName(sessionId), name);
      }),
  );
});
