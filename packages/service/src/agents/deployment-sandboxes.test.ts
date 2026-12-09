import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { conversations } from "@repo/database/schemas/storage";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { AGENT_CHAT } from "@repo/features/agent-wire";
import { SandboxRegistry, sandboxRegistry } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, memorySandboxEntry } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer } from "effect";
import { HttpClient } from "effect/http";
import { warmedAgent } from "./agent-lifecycle.js";
import { deploymentSandboxCap, deploymentSandboxLayer } from "./deployment-sandboxes.js";

const PREVIEW = { VERCEL_ENV: "preview", DATABASE_URL: "postgres://preview.test/vespin" };

const PRODUCTION = { VERCEL_ENV: "production" };

const PRODUCTION_SANDBOX = "agent-sandbox-c71db8b97e939884f994a76cba03ae5c";

const PREVIEW_SANDBOX = "pv1a2b3c-agent-sandbox-4fa6";

const UNREACHABLE = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make(() => Effect.die("a test reached the network")),
);

const watchedSandbox = (standing: string) => {
  const asked: string[] = [];

  const sandbox = memorySandbox({
    refuse: (_call, name) => {
      asked.push(name);

      return undefined;
    },
  });

  sandbox.stand({ name: standing });

  return Object.assign(sandbox, { asked });
};

it.layer(getTestDB())("a deployment's sandboxes", (it) => {
  it.effect.each([
    { deployment: "a Preview", environment: PREVIEW, foreign: PRODUCTION_SANDBOX },
    { deployment: "production", environment: PRODUCTION, foreign: PREVIEW_SANDBOX },
  ])(
    "$deployment never asks the provider about another deployment's sandbox",
    ({ environment, foreign }) =>
      Effect.gen(function* () {
        const sandbox = watchedSandbox(foreign);

        const refused = yield* Effect.flip(
          Effect.flatMap(SandboxRegistry, (registry) =>
            Effect.flatMap(registry.cloud(registry.deploymentDefault), (scoped) =>
              scoped.delete(foreign),
            ),
          ).pipe(Effect.provide(deploymentSandboxLayer(sandbox.layer, environment))),
        );

        assert.equal(refused._tag, "SandboxUnavailable");
        assert.deepEqual(sandbox.asked, []);
        assert.ok(sandbox.state.sandboxes.has(foreign));
      }),
  );

  it.effect(
    "a Preview's hidden chat lets go of no sandbox its database copied from production",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
        const sessionId = `wrun_${randomUUID()}`;
        const at = new Date("2026-12-06T16:53:00Z");
        const db = yield* Database;

        const [agent] = yield* db
          .select({ conversationId: agentTable.conversationId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

        yield* db
          .update(conversations)
          .set({ runtimeSessionId: sessionId })
          .where(eq(conversations.id, agent?.conversationId ?? ""));

        yield* adoptedSessionSandbox(
          { sessionId, agentId, recordedAt: at },
          { provider: MEMORY_PROVIDER, namespace: "", instanceId: PRODUCTION_SANDBOX },
        );
        yield* recordAgentSandboxOpen(agentId, {
          sandboxName: PRODUCTION_SANDBOX,
          at,
          writtenBefore: at,
        });
        const production = watchedSandbox(PRODUCTION_SANDBOX);

        yield* warmedAgent(userId, agentId, {
          chat: AGENT_CHAT.HIDDEN,
          holder: "panel-fixture",
        }).pipe(
          Effect.provide(
            Layer.merge(deploymentSandboxLayer(production.layer, PREVIEW), UNREACHABLE),
          ),
        );

        assert.deepEqual(production.asked, []);
        assert.deepEqual(production.state.deleted, []);
        assert.deepEqual(production.state.snapshots, []);
      }),
  );
});

it.effect.each([
  { deployment: "a Preview", environment: PREVIEW, hours: 5 },
  { deployment: "production", environment: PRODUCTION, hours: 24 },
])("$deployment creates a sandbox that lives $hours hours at most", ({ environment, hours }) =>
  Effect.gen(function* () {
    const memory = memorySandbox();

    const registry = sandboxRegistry(
      [memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, memory.provider, true)],
      {
        deploymentDefault: undefined,
        unextendedCap: Duration.hours(24),
        cap: deploymentSandboxCap(environment),
      },
    );

    const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.VERCEL);
    yield* sandbox.create({
      label: "agent-sandbox-fixture",
      from: { blank: true },
      tags: {},
      env: {},
    });

    assert.deepEqual(
      memory.state.made.map((made) => made.lifetimeMs),
      [Duration.toMillis(Duration.hours(hours))],
    );
  }),
);
