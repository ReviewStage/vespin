import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { createAgent } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { SANDBOX_STATUS } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { Clock, Effect, Layer, Option, Redacted } from "effect";
import type { WireRecord } from "../core.js";
import { PageLinks } from "../pages/page-links.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { type PortsReach, runListPorts, runSharePort } from "./port-tools.js";
import { type AgentSandbox, agentSandboxLayer } from "./terminal/agent-sandbox.js";

const SANDBOX = "agent-sandbox-ports-fixture";

const PORT = 3000;

const SOCKET_TABLE = [
  "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
  "   0: 00000000:0BB8 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 41001",
].join("\n");

const PAGE_LINKS = Layer.succeed(PageLinks, {
  sandbox: {
    origin: "https://pages.test",
    key: Redacted.make("page-key-fixture"),
    appOrigins: ["https://app.test"],
  },
});

type PortsTool = (
  reach: PortsReach,
) => Effect.Effect<WireRecord, never, AgentSandbox | DatabaseServices | PageLinks>;

const ranOn = (routedPorts: readonly number[] | undefined, tool: PortsTool) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser();
    const task = yield* startTask(userId, { name: "Ports", repository: "acme/relay" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: `start-${randomUUID()}`,
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: null,
      prompt: null,
      repository: "acme/relay",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    assert.ok(Option.isSome(started));
    const { agent } = started.value;
    const sessionId = `wrun_${randomUUID()}`;
    const now = new Date(yield* Clock.currentTimeMillis);
    yield* claimRuntimeSession({ userId, conversationId: agent.conversationId }, sessionId, now);

    yield* adoptedSessionSandbox(
      { sessionId, agentId: agent.id, recordedAt: now },
      { provider: MEMORY_PROVIDER, namespace: "", instanceId: SANDBOX },
    );

    const sandbox = memorySandbox(
      {
        run: (command) =>
          command.ask.args?.some((arg) => arg.includes("/proc/net/tcp"))
            ? { exitCode: 0, stdout: `${SOCKET_TABLE}\n`, stderr: "" }
            : undefined,
      },
      routedPorts === undefined ? {} : { routedPorts: [...routedPorts] },
    );

    sandbox.stand({
      name: SANDBOX,
      status: SANDBOX_STATUS.RUNNING,
      createdAt: now.getTime(),
      tags: { sessionId },
    });

    const layer = Layer.mergeAll(
      Layer.provide(
        agentSandboxLayer,
        Layer.mergeAll(
          LOCAL_AGENT_ENVIRONMENT,
          Layer.succeed(AgentImage, fixtureAgentImage()),
          sandbox.layer,
        ),
      ),
      PAGE_LINKS,
    );

    const answer = yield* tool({ userId, agentId: agent.id }).pipe(Effect.provide(layer));

    return { answer, commands: sandbox.state.commands.length };
  });

const sharing = (reach: PortsReach) => runSharePort(reach, { port: PORT });

it.layer(getTestDB())("the port tools", (it) => {
  it.effect(
    "on a machine that routes no ports, share_port answers that ports aren't available there yet, before any relay starts",
    () =>
      Effect.gen(function* () {
        const host = yield* ranOn([], sharing);
        assert.deepEqual(host.answer, {
          status: "rejected",
          reason:
            "Not shared: ports and preview links aren't available yet on the Mac you run on, so no link can open on it.",
        });
        assert.equal(host.commands, 0);

        const cloud = yield* ranOn(undefined, sharing);
        assert.equal(cloud.answer.status, "accepted");
      }),
  );

  it.effect(
    "on a machine that routes no ports, list_ports answers that ports aren't available there yet, not an empty list",
    () =>
      Effect.gen(function* () {
        const host = yield* ranOn([], runListPorts);
        assert.deepEqual(host.answer, {
          status: "rejected",
          reason:
            "Not listed: ports and preview links aren't available yet on the Mac you run on, so no port can be shared from it.",
        });

        const cloud = yield* ranOn(undefined, runListPorts);
        assert.equal(cloud.answer.status, "accepted");
        assert.deepEqual(cloud.answer.ports, [PORT]);
      }),
  );
});
