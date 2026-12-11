import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect, Option } from "effect";
import { standingOfAgent } from "../tool-catalog/gates.js";
import { agentCoderInstructions } from "./instructions.js";

const ON_THE_MAC = "You run straight on the developer's own machine";

const instructionsOn = (onHostVm: boolean) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );
    const task = yield* startTask(userId, { name: "Invitations" });
    const deviceId = randomUUID();

    yield* registerDevice(userId, {
      id: deviceId,
      name: "Studio",
      ...DEVICE_LAYOUT,
      capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
    });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: "# Invitations\n",
      prompt: null,
      repository: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      machine: AGENT_MACHINE.DEVICE,
      deviceId,
      ...(onHostVm ? { sandboxProvider: SANDBOX_PROVIDER.HOST } : undefined),
    });

    const agent = Option.getOrThrow(started).agent;

    return agentCoderInstructions(agent, {
      authorship: undefined,
      workspace: "acme",
      developerName: undefined,
      standing: yield* standingOfAgent(Option.some(agent)),
      harness: RUNNER_HARNESS.CLAUDE_CODE,
    });
  });

it.layer(getTestDB())("a coding agent's instructions", (it) => {
  it.effect(
    "an agent in a VM on its starter's Mac is told it runs in a sandbox, as in the cloud, and one in a folder there that it runs on the Mac itself",
    () =>
      Effect.gen(function* () {
        assert.ok(!(yield* instructionsOn(true)).includes(ON_THE_MAC));
        assert.ok((yield* instructionsOn(false)).includes(ON_THE_MAC));
      }),
  );
});
