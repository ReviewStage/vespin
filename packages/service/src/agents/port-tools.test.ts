import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { createAgent } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { SANDBOX_STATUS } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { Clock, Effect, Layer, Option, Redacted } from "effect";
import { PageLinks } from "../pages/page-links.js";
import { fixtureAgentImage } from "../testing/agent-image-fake.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { LOCAL_AGENT_ENVIRONMENT } from "../testing/local-agent.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { runSharePort } from "./port-tools.js";
import { agentSandboxLayer } from "./terminal/agent-sandbox.js";

const SANDBOX = "agent-sandbox-ports-fixture";

const PORT = 3000;

const PAGE_LINKS = Layer.succeed(PageLinks, {
  sandbox: {
    origin: "https://pages.test",
    key: Redacted.make("page-key-fixture"),
    appOrigins: ["https://app.test"],
  },
});

const sharing = (routedPorts: readonly number[] | undefined) =>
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
      {},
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

    const answer = yield* runSharePort({ userId, agentId: agent.id }, { port: PORT }).pipe(
      Effect.provide(layer),
    );

    return { answer, commands: sandbox.state.commands.length };
  });

it.layer(getTestDB())("the share_port tool", (it) => {
  it.effect(
    "on a machine that routes no ports, share_port answers that ports aren't available there yet, before any relay starts",
    () =>
      Effect.gen(function* () {
        const host = yield* sharing([]);
        assert.deepEqual(host.answer, {
          status: "rejected",
          reason:
            "Not shared: ports and preview links aren't available yet on the Mac you run on, so no link can open on it.",
        });
        assert.equal(host.commands, 0);

        const cloud = yield* sharing(undefined);
        assert.equal(cloud.answer.status, "accepted");
      }),
  );
});
