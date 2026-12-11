import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { createAgent, readAgent } from "@repo/database/models/agent-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { registerDevice } from "@repo/database/models/device-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  getTestDB,
  openAccount,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import {
  chiefOfStaffStarterInstructions,
  MANAGER_TEMPLATE_DRAFT,
} from "@repo/features/manager-templates";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect, Option } from "effect";
import { expect } from "vitest";
import { changedAgent } from "../agent-change.js";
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

  it.effect(
    "an uncustomized Chief of Staff and template Manager receive live starter instructions until custom instructions are written",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);

        const chiefId = Option.getOrThrow(
          yield* ensureChiefOfStaff(
            { userId, workspaceId },
            {
              model: "anthropic/claude-opus-5.5",
              effort: "medium",
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
              permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
            },
          ),
        );

        const chief = Option.getOrThrow(yield* readAgent(userId, chiefId));
        expect(chief.instructions).toBeNull();

        const renderFor = (agent: typeof chief, developerName?: string) =>
          Effect.map(standingOfAgent(Option.some(agent)), (standing) =>
            agentCoderInstructions(agent, {
              authorship: undefined,
              workspace: "acme",
              developerName,
              standing,
              harness: RUNNER_HARNESS.CLAUDE_CODE,
            }),
          );

        expect(yield* renderFor(chief, "Dean")).toContain(
          `<instructions>\n${chiefOfStaffStarterInstructions("Dean")}\n</instructions>`,
        );
        expect(yield* renderFor(chief, "Ada")).toContain(
          `<instructions>\n${chiefOfStaffStarterInstructions("Ada")}\n</instructions>`,
        );

        const customizedChief = Option.getOrThrow(
          yield* changedAgent(userId, chief, { instructions: "Focus on reliability." }),
        ).agent;

        expect(yield* renderFor(customizedChief, "Ada")).toContain(
          "<instructions>\nFocus on reliability.\n</instructions>",
        );

        const clearedChief = Option.getOrThrow(
          yield* changedAgent(userId, customizedChief, { instructions: "" }),
        ).agent;

        expect(yield* renderFor(clearedChief, "Ada")).not.toContain("<instructions>");

        const templated = Option.getOrThrow(
          yield* createAgent(userId, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            title: "Backend Engineer",
            kind: AGENT_KIND.MANAGER,
            managerTemplate: "backend",
            model: "anthropic/claude-opus-5.5",
            effort: "medium",
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
          }),
        ).agent;

        expect(templated.instructions).toBeNull();
        expect(yield* renderFor(templated)).toContain(
          `<instructions>\n${MANAGER_TEMPLATE_DRAFT.backend.instructions}\n</instructions>`,
        );

        const customizedTemplate = Option.getOrThrow(
          yield* changedAgent(userId, templated, { instructions: "Own billing APIs." }),
        ).agent;

        expect(customizedTemplate.managerTemplate).toBeNull();
        expect(yield* renderFor(customizedTemplate)).toContain(
          "<instructions>\nOwn billing APIs.\n</instructions>",
        );
      }),
  );
});
