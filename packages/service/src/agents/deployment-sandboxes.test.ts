import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { agentTable } from "@repo/database/schemas/agent";
import { conversations } from "@repo/database/schemas/storage";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { AGENT_CHAT } from "@repo/features/agent-wire";
import { SANDBOX_IDS, type SandboxIds, SandboxRegistry, sandboxRegistry } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox, memorySandboxEntry } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer, Result } from "effect";
import { HttpClient } from "effect/http";
import { warmedAgent } from "./agent-lifecycle.js";
import { deploymentSandboxLayer, deploymentSandboxNamespace } from "./deployment-sandboxes.js";

const PREVIEW = { VERCEL_ENV: "preview", DATABASE_URL: "postgres://preview.test/vespin" };

const PRODUCTION = { VERCEL_ENV: "production" };

const PRODUCTION_SANDBOX = "agent-sandbox-c71db8b97e939884f994a76cba03ae5c";

const PREVIEW_SANDBOX = "pv1a2b3c-agent-sandbox-4fa6";

const UNREACHABLE = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make(() => Effect.die("a test reached the network")),
);

const BLANK_CREATE = { from: { blank: true }, tags: {}, env: {} } as const;

const watchedSandbox = (standing: string, ids: SandboxIds = SANDBOX_IDS.LABELED) => {
  const asked: string[] = [];

  const sandbox = memorySandbox(
    {
      refuse: (_call, name) => {
        asked.push(name);

        return undefined;
      },
    },
    { ids },
  );

  sandbox.stand({ name: standing });

  return Object.assign(sandbox, { asked });
};

const previewSandbox = (sandbox: ReturnType<typeof watchedSandbox>) =>
  Effect.flatMap(SandboxRegistry, (registry) => registry.cloud(registry.deploymentDefault)).pipe(
    Effect.provide(deploymentSandboxLayer(sandbox.layer, PREVIEW)),
  );

it("a Preview that can name neither its database nor its deployment gets no namespace", () => {
  const unreadable = { VERCEL_ENV: "preview", DATABASE_URL: "not a url", VERCEL_URL: " " };

  expect(() => deploymentSandboxNamespace(unreadable)).toThrow("DATABASE_URL");
  expect(deploymentSandboxNamespace({ ...unreadable, VERCEL_URL: "preview.vercel.test" })).toMatch(
    /^pv[0-9a-f]{6}-$/,
  );
});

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

  it.effect("every command a deployment runs or starts gets the standing env under its own", () =>
    Effect.gen(function* () {
      const envs: (Readonly<Record<string, string>> | undefined)[] = [];

      const sandbox = memorySandbox({
        run: (command) => {
          envs.push(command.ask.env);

          return { exitCode: 0, stdout: "", stderr: "" };
        },
        start: (command) => {
          envs.push(command.ask.env);
        },
      });

      sandbox.stand({ name: PRODUCTION_SANDBOX });
      const ask = { command: "true", args: [], env: { NO_COLOR: "0", TOKEN: "fixture" } };

      yield* Effect.flatMap(SandboxRegistry, (registry) =>
        Effect.flatMap(registry.cloud(registry.deploymentDefault), (scoped) =>
          Effect.andThen(
            scoped.run(PRODUCTION_SANDBOX, ask),
            scoped.start(PRODUCTION_SANDBOX, { ...ask, sudo: false }),
          ),
        ),
      ).pipe(Effect.provide(deploymentSandboxLayer(sandbox.layer, PRODUCTION)));

      const standing = { NO_COLOR: "0", GH_STACK_NO_UPDATE_NOTIFIER: "1", TOKEN: "fixture" };
      assert.deepEqual(envs, [standing, standing]);
    }),
  );

  it.effect(
    "a Preview neither deletes nor restores a snapshot, nor reaches a box, that it never recorded",
    () =>
      Effect.gen(function* () {
        const production = watchedSandbox(PRODUCTION_SANDBOX, SANDBOX_IDS.OPAQUE);
        const { id: snapshotId } = yield* production.service.snapshot(PRODUCTION_SANDBOX);
        const made = production.state.made.length;

        const answers = yield* Effect.flatMap(previewSandbox(production), (preview) =>
          Effect.all(
            [
              preview.deleteSnapshot(snapshotId),
              preview.create({ ...BLANK_CREATE, label: "restored", from: { snapshotId } }),
              preview.get(PRODUCTION_SANDBOX),
            ].map(Effect.result),
          ),
        );

        assert.deepEqual(
          answers.map((answer) => (Result.isFailure(answer) ? answer.failure._tag : "answered")),
          ["answered", "SnapshotGone", "SandboxUnavailable"],
        );
        assert.deepEqual(production.state.goneSnapshots, new Set());
        assert.equal(production.state.made.length, made);
      }),
  );

  it.effect("a Preview restores and deletes what it made itself", () =>
    Effect.gen(function* () {
      const sandbox = watchedSandbox(PRODUCTION_SANDBOX, SANDBOX_IDS.OPAQUE);
      const preview = yield* previewSandbox(sandbox);

      const made = yield* preview.create({ ...BLANK_CREATE, label: "made" });
      const { id: snapshotId } = yield* preview.snapshot(made.name);

      const restored = yield* preview.create({
        ...BLANK_CREATE,
        label: "restored",
        from: { snapshotId },
      });

      yield* preview.deleteSnapshot(snapshotId);
      yield* preview.delete(restored.name);

      assert.deepEqual(
        { gone: sandbox.state.goneSnapshots, deleted: sandbox.state.deleted },
        { gone: new Set([snapshotId]), deleted: [restored.name] },
      );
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

        yield* warmedAgent(yield* memberDb(userId), agentId, {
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

  it.effect("a Preview creates a sandbox that lives exactly as long as production's", () =>
    Effect.gen(function* () {
      const lifetimes = yield* Effect.forEach([PREVIEW, PRODUCTION], (environment) => {
        const memory = memorySandbox({ fixedLifetime: true });

        const registry = Layer.effect(
          SandboxRegistry,
          sandboxRegistry([memorySandboxEntry(SANDBOX_PROVIDER.VERCEL, memory, true)], {
            deploymentDefault: SANDBOX_PROVIDER.VERCEL,
            unextendedCap: Duration.hours(24),
          }),
        );

        return Effect.flatMap(SandboxRegistry, (scoped) =>
          Effect.flatMap(scoped.cloud(scoped.deploymentDefault), (sandbox) =>
            sandbox.create({ ...BLANK_CREATE, label: "agent-sandbox-fixture" }),
          ),
        ).pipe(
          Effect.provide(deploymentSandboxLayer(registry, environment)),
          Effect.map(() =>
            memory.state.made.map((made) =>
              made.expiresAt === undefined ? undefined : made.expiresAt - made.createdAt,
            ),
          ),
        );
      });

      const day = Duration.toMillis(Duration.hours(24));
      assert.deepEqual(lifetimes, [[day], [day]]);
    }),
  );
});
