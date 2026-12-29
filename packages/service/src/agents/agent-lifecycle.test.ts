import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  agentSandboxBeatsOf,
  agentSandboxHeld,
  recordAgentSandboxBeat,
} from "@repo/database/models/agent-sandbox-holds";
import { recordAgentSandboxOpen } from "@repo/database/models/agent-sandboxes";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { user } from "@repo/database/schemas/auth";
import { conversations, turns } from "@repo/database/schemas/storage";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_CHAT } from "@repo/features/agent-wire";
import {
  SANDBOX_GIT_CREDENTIAL,
  SANDBOX_IDS,
  SANDBOX_PORT_AUTH,
  Sandbox,
  SandboxRegistry,
} from "@repo/sandbox";
import { MEMORY_PROVIDER } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq, inArray } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { HttpClient } from "effect/http";
import { deletedAgent, warmedAgent } from "./agent-lifecycle.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";

const BEAT_AT = new Date("2026-12-10T05:00:00Z");

const UNREACHED = Layer.mergeAll(
  Layer.mock(Sandbox)({
    provider: MEMORY_PROVIDER,
    namespace: "",
    ids: SANDBOX_IDS.LABELED,
    defaultVcpus: 2,
    untouchedLifetime: undefined,
    snapshotRetention: undefined,
    pausedSavedAfter: undefined,
    portAuth: SANDBOX_PORT_AUTH.NONE,
    gitCredential: SANDBOX_GIT_CREDENTIAL.HELPER,
    capabilities: {
      extendTimeout: false,
      snapshot: false,
      snapshotKeepsSource: false,
      snapshotEventual: false,
      sizes: false,
      pause: false,
      pauseKeepsMemory: false,
      stdin: false,
      volumes: false,
    },
  }),
  Layer.mock(SandboxRegistry)({
    deploymentDefault: SANDBOX_PROVIDER.VERCEL,
    namespace: "",
    cloudProviders: [SANDBOX_PROVIDER.VERCEL],
    entry: () => undefined,
  }),
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make(() => Effect.die("unreached")),
  ),
);

const openedCloudAgent = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
  const agentId = yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
  const sessionId = randomUUID();
  const sandboxName = `agent-sandbox-${sessionId}`;
  yield* adoptedSessionSandbox(
    { sessionId, agentId, recordedAt: BEAT_AT },
    { provider: MEMORY_PROVIDER, namespace: "", instanceId: sandboxName },
  );

  const [row] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId));

  assert.ok(row);

  yield* db
    .update(conversations)
    .set({ runtimeSessionId: sessionId })
    .where(eq(conversations.id, row.conversationId));
  yield* recordAgentSandboxOpen(agentId, {
    sandboxName,
    at: BEAT_AT,
    writtenBefore: BEAT_AT,
  });

  return { owner, agentId, sandboxName };
});

it.layer(getTestDB())("warming an agent", (it) => {
  it.effect("hiding an archived agent's panel releases its chat hold", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { owner, agentId, sandboxName } = yield* openedCloudAgent;
      const beat = { kind: AGENT_SANDBOX_BEAT_KIND.CHAT, holder: "panel" };
      yield* recordAgentSandboxBeat(sandboxName, beat, BEAT_AT);
      yield* db.update(agentTable).set({ archivedAt: BEAT_AT }).where(eq(agentTable.id, agentId));
      assert.equal(yield* agentSandboxHeld(sandboxName, BEAT_AT), true);

      yield* warmedAgent(yield* memberDb(owner), agentId, {
        chat: AGENT_CHAT.HIDDEN,
        holder: beat.holder,
      }).pipe(Effect.provide(UNREACHED));

      assert.equal(yield* agentSandboxHeld(sandboxName, BEAT_AT), false);
    }),
  );

  it.effect("showing a cloud agent's chat writes no beat to hold its sandbox up", () =>
    Effect.gen(function* () {
      const { owner, agentId, sandboxName } = yield* openedCloudAgent;

      yield* warmedAgent(yield* memberDb(owner), agentId, {
        chat: AGENT_CHAT.SHOWN,
        holder: "panel",
      }).pipe(Effect.provide(UNREACHED));

      assert.deepEqual(yield* agentSandboxBeatsOf(sandboxName), []);
    }),
  );
});

it.layer(getTestDB())("deleting an agent", (it) => {
  it.effect("a Manager's fork with a turn under way is stopped, then goes with it", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner);
      const fork = yield* openManagerAgent(owner, manager.organizationId);
      yield* db
        .update(agentTable)
        .set({ forkOf: manager.id, forkKey: "thread:a" })
        .where(eq(agentTable.id, fork.id));
      yield* db.insert(turns).values({
        userId: owner,
        conversationId: fork.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.QUEUED,
      });

      yield* deletedAgent(
        storeWriter({ tools: CODER_TOOL_SET }),
        yield* memberDb(owner),
        manager.id,
      ).pipe(Effect.provide(UNREACHED));

      const left = yield* db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(inArray(agentTable.id, [manager.id, fork.id]));

      assert.deepEqual(left, []);
    }),
  );
});
