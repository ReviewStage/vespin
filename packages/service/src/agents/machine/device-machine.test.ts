/**
 * device-machine.test.ts -- a local agent's machine over a real dialect: its launch laid out under the agents folder its Mac registered, its launch's secrets sealed in the row and handed over open once, a read that waits for its Mac's answer or is unavailable while the Mac is away, a tool's relative path read under the agent's own checkout there, a launch or a message refused while it is away, a turn whose runner the Mac settled as gone settled lost, a run taken from a Mac quiet past its lease, and, over the sync hub, every write to the agent's lines and requests notifying its account, which wakes the Mac's held reads and the machine's waits within a coalesce window.
 *
 * Synthetic accounts, agents, Macs, bearers, and keys throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { enrollOwnDevice, removeHost } from "@repo/database/models/host-store";
import { device } from "@repo/database/schemas/device";
import { deviceAgentLine } from "@repo/database/schemas/device-agent";
import { getTestDB } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option, Redacted } from "effect";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { openLocalAgent } from "../../testing/local-agent.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { AgentSandbox, type AgentSandboxService } from "../terminal/agent-sandbox.js";
import { LaunchRefused } from "./agent-machine.js";
import { deviceMachine } from "./device-machine.js";

const RING = `1:${Buffer.alloc(32, 7).toString("base64")}`;
const BEARER = "fixture-runner-bearer-0123456789";
const PLAN_TOKEN = "sk-ant-oat01-fixture-plan-token";
const FIRST_LINES = '{"harness":"claude_code"}\n{"type":"message"}\n';
const ENV = { CLAUDE_CODE_OAUTH_TOKEN: PLAN_TOKEN, APP_RUNNER_BEARER: BEARER };

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(RING),
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

/** The runner launched in the agent's place, found by its session as a relaunch finds it. */
const launched = (opened: Effect.Success<ReturnType<typeof openLocalAgent>>) =>
  Effect.gen(function* () {
    const machine = yield* deviceMachine;
    const found = Option.getOrUndefined(yield* machine.findPlace(opened.userId, opened.session));
    assert.ok(found?.running !== undefined, "a local agent's place always stands");

    return yield* machine.launchRunner(found.running, {
      env: ENV,
      userId: opened.userId,
      agentId: opened.agent.id,
      name: found.name,
      ready: Effect.void,
      firstLines: () => Effect.succeed({ lines: FIRST_LINES, mark: { firstSequence: 4 } }),
      abandon: () => Effect.void,
    });
  });

/** GitHub unreached, sandboxes kept in memory, which a Mac's agent never reaches, nor the Terminal's wake of one, and the Blob store a file kept from a Mac is put in. */
const NO_REACH = Layer.mergeAll(
  NO_GITHUB,
  memorySandbox().layer,
  memoryBlobStore().layer,
  // SAFETY: a Mac's agent has no sandbox to wake, so no call of it is ever made.
  Layer.succeed(AgentSandbox, {} as AgentSandboxService),
);

it.layer(Layer.mergeAll(getTestDB(), Layer.succeed(HostedEnvironment, ENVIRONMENT), NO_REACH))(
  "a local agent's machine",
  (it) => {
    it.effect(
      "an agent on a host its account removed is refused by name, one on a host from before the folders a launch lays out as away, and one on no Mac of the account's as before",
      () =>
        Effect.gen(function* () {
          const { userId, deviceId, agent } = yield* openLocalAgent();
          const machine = yield* deviceMachine;
          const db = yield* Database;
          // The Mac stands as a host from before its temp and attachments folders registered it.
          yield* db
            .update(device)
            .set({ tempFolder: null, attachmentsFolder: null })
            .where(eq(device.id, deviceId));
          const outdated = yield* Effect.flip(machine.layout(agent));
          // The Mac the agent is pinned to is enrolled and removed, as Settings › Hosts removes one.
          yield* enrollOwnDevice(userId, {
            id: deviceId,
            version: "0.1.0",
            secretHash: `secret-${randomUUID()}`,
          });

          const unregistered = yield* Effect.flip(
            machine.layout({ ...agent, deviceId: randomUUID() }),
          );

          assert.notEqual(yield* removeHost(userId, deviceId), undefined);

          const refused = yield* Effect.flip(machine.layout(agent));

          assert.ok(refused instanceof LaunchRefused);
          assert.equal(refused.deviceRemoved, true);
          assert.ok(outdated instanceof LaunchRefused);
          assert.equal(outdated.deviceAway, true, "a host from before its folders reads away");
          assert.ok(unregistered instanceof LaunchRefused);
          assert.equal(
            unregistered.deviceRemoved,
            undefined,
            "a device never removed is no removed host",
          );
        }),
    );

    it.effect("a launch's secrets are sealed in its line and handed over open once", () =>
      Effect.gen(function* () {
        const opened = yield* openLocalAgent();
        const { handle } = yield* launched(opened);
        const db = yield* Database;

        const [row] = yield* db
          .select({ sealed: deviceAgentLine.sealedSecrets, payload: deviceAgentLine.payload })
          .from(deviceAgentLine)
          .where(eq(deviceAgentLine.id, handle.command));

        const stored = JSON.stringify(row);

        const first = yield* claimedDeviceAgentLine(opened.userId, opened.deviceId, handle.command);

        const second = yield* claimedDeviceAgentLine(
          opened.userId,
          opened.deviceId,
          handle.command,
        );

        const [after] = yield* db
          .select({ sealed: deviceAgentLine.sealedSecrets })
          .from(deviceAgentLine)
          .where(eq(deviceAgentLine.id, handle.command));

        assert.notEqual(row?.sealed ?? null, null, "the line carries its secrets sealed");

        for (const secret of [BEARER, PLAN_TOKEN, Buffer.from(BEARER).toString("base64")]) {
          assert.ok(!stored.includes(secret), "no secret stands in the row in the clear");
        }

        assert.deepEqual(
          Option.map(first, (claimed) => ("secrets" in claimed ? claimed.secrets : undefined)),
          Option.some({ env: ENV, stdin: FIRST_LINES }),
        );
        assert.ok(Option.isNone(second), "a line is claimed once");
        assert.equal(after?.sealed, null, "the claim clears the row's copy");
      }),
    );
  },
);
