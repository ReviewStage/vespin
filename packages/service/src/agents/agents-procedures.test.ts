import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  adoptedSessionSandbox,
  sessionSandboxOf,
} from "@repo/database/models/agent-session-sandboxes";
import { createAgent, updateManagerInstructionsCommitted } from "@repo/database/models/agent-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { agentTable } from "@repo/database/schemas/agent";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
  startTask,
  WORKSPACE_ROLE,
} from "@repo/database/testing";
import { AGENT_BOUNDS, AGENT_CREDENTIAL_SOURCE, AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  SANDBOX_STATE,
  type SandboxState,
  type TerminalSummary,
} from "@repo/features/terminal-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { MANAGER_BACKGROUND_KIND } from "@repo/wire/agents";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, type Context, Effect, Layer, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import { HostedEnvironment } from "../environment.js";
import { recordingProductAnalytics } from "../events/server-events.js";
import type { WebServices } from "../runtime.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { keepAwakeDetached } from "../testing/session-sandboxes-fake.js";
import { agentPortsProcedures } from "./agent-ports-procedures.js";
import { agentsProcedures } from "./agents-procedures.js";
import { SessionSandboxes } from "./session-sandboxes.js";
import { AgentSandbox, type AgentSandboxService, SHELL_REFUSAL } from "./terminal/agent-sandbox.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const ORIGIN = "https://app.test";

const SHELL: TerminalSummary = {
  id: "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d",
  title: "zsh",
  command: "zsh",
  cwd: "/workspace/repository",
  running: false,
};

const PORTS = [3000, 5173];

function scriptedSandbox(state: SandboxState) {
  const asked: { readonly what: string; readonly sessionId: string }[] = [];
  let standing = state;
  const shells = () => (standing === SANDBOX_STATE.RUNNING ? [SHELL] : []);

  const service: AgentSandboxService = {
    terminals: (sessionId) =>
      Effect.sync(() => {
        asked.push({ what: "terminals", sessionId });

        return { sandbox: standing, terminals: shells() };
      }),
    listeningPorts: (sessionId) =>
      Effect.sync(() => {
        asked.push({ what: "ports", sessionId });
        const running = standing === SANDBOX_STATE.RUNNING;

        return { running, ports: running ? PORTS : [] };
      }),
    share: () => Effect.die("the tab shares nothing"),
    unshare: () => Effect.die("the tab shares nothing"),
    preview: () => Effect.die("the tab previews nothing"),
    revivePreview: () => Effect.die("the tab previews nothing"),
    shared: () => Effect.die("the tab shares nothing"),
    start: (sessionId, terminalId) =>
      Effect.sync(() => {
        asked.push({ what: "start", sessionId });

        return standing === SANDBOX_STATE.RUNNING
          ? Result.succeed({ ...SHELL, id: terminalId })
          : Result.fail({ kind: SHELL_REFUSAL.NOT_RUNNING, sandbox: standing });
      }),
    rename: () => Effect.succeed(Result.succeed(undefined)),
    kill: () => Effect.succeed(Result.succeed(undefined)),
    run: () => Effect.die("no test runs a run action here"),
    stop: () => Effect.die("no test stops a run action here"),
    output: () => Effect.die("no test reads a run action's output here"),
    resume: (sessionId) =>
      Effect.sync(() => {
        asked.push({ what: "resume", sessionId });
        standing = SANDBOX_STATE.RUNNING;

        return standing;
      }),
    open: () => Effect.die("the routes open nothing"),
  };

  return { layer: Layer.succeed(AgentSandbox, service), service, asked };
}

const openAgentWith = (options: { readonly claimed: boolean }) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser();
    const task = yield* startTask(userId, { name: "Terminal tab", repository: "acme/relay" });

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

    if (options.claimed) {
      yield* claimRuntimeSession(
        { userId, conversationId: agent.conversationId },
        sessionId,
        new Date(yield* Clock.currentTimeMillis),
      );
    }

    return { userId, agent, sessionId };
  });

const openAgent = openAgentWith({ claimed: true });

const ANALYTICS = recordingProductAnalytics();

const standing = (bearers: ReadonlyMap<string, string>, sandbox: Layer.Layer<AgentSandbox>) =>
  Effect.gen(function* () {
    const services = yield* Effect.context<SqlClient.SqlClient | Database | SandboxRegistry>().pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          ANALYTICS.layer,
          noNetwork,
          Layer.succeed(HostedEnvironment, noHostedEnvironment),
        ),
      ),
    );

    const resolveUserId = (incoming: Request) =>
      Effect.succeed(
        Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
      );

    const handle = hostedFetchAsClient({
      agentPorts: agentPortsProcedures({ resolveUserId, sandbox }),
      agents: agentsProcedures({
        resolveUserId,
        sandbox,
        sessionSandboxes: Layer.succeed(SessionSandboxes, {
          deleteFor: () => Effect.die("the terminals routes delete no sandbox"),
        }),
        keepAwake: keepAwakeDetached,
      }),
    });

    // SAFETY: the terminal procedures yield the store and the network alone, which is all a test provides of the web runtime's services.
    const webServices = services as Context.Context<WebServices>;

    const bytes = (
      path: string,
      bearer: string | undefined,
      init: { method?: string; body?: string; headers?: Record<string, string> } = {},
    ) =>
      Effect.promise(async () => {
        const response = await handle(
          new Request(new URL(path, ORIGIN), {
            method: init.method ?? "GET",
            headers: {
              ...(bearer === undefined ? undefined : { authorization: bearer }),
              ...(init.body === undefined ? undefined : { "content-type": "application/json" }),
              ...init.headers,
            },
            ...(init.body === undefined ? undefined : { body: init.body }),
          }),
          webServices,
        );

        return {
          status: response.status,
          contentType: response.headers.get("content-type"),
          cacheControl: response.headers.get("cache-control"),
          text: await response.text(),
        };
      });

    const call = (path: string, bearer: string, init: { method?: string; body?: object } = {}) =>
      Effect.map(
        bytes(path, bearer, {
          ...(init.method === undefined ? undefined : { method: init.method }),
          ...(init.body === undefined ? undefined : { body: JSON.stringify(init.body) }),
        }),
        (answered) => ({ status: answered.status, body: JSON.parse(answered.text) }),
      );

    return Object.assign(call, { bytes });
  });

const terminalsOf = (agentId: string) => `/api/agents/${agentId}/terminals`;
const _resumeOf = (agentId: string) => `/api/agents/${agentId}/sandbox/resume`;
const portsOf = (agentId: string) => `/api/agents/${agentId}/ports`;
const terminalOf = (agentId: string, terminalId: string) => `${terminalsOf(agentId)}/${terminalId}`;

it.layer(SUITE)("resetting an agent's sandbox", (it) => {
  it.effect("another account cannot reset it, and its member's reset forgets its binding", () =>
    Effect.gen(function* () {
      const { userId, agent, sessionId } = yield* openAgent;
      const stranger = yield* openGithubUser();
      const instance = `agent-sandbox-${randomUUID()}`;
      yield* adoptedSessionSandbox(
        { sessionId, agentId: agent.id, recordedAt: new Date(0) },
        { provider: MEMORY_PROVIDER, namespace: "", instanceId: instance },
      );

      const call = yield* standing(
        new Map([
          ["Bearer owner", userId],
          ["Bearer stranger", stranger],
        ]),
        scriptedSandbox(SANDBOX_STATE.STOPPED).layer,
      );

      const path = `/api/agents/${agent.id}/sandbox/reset`;
      const refused = yield* call(path, "Bearer stranger", { method: "POST" });
      assert.equal(refused.status, 404);
      assert.ok(Option.isSome(yield* sessionSandboxOf(sessionId)));

      const reset = yield* call(path, "Bearer owner", { method: "POST" });
      assert.equal(reset.status, 200);
      assert.equal(reset.body.agent.id, agent.id);
      assert.ok(Option.isNone(yield* sessionSandboxOf(sessionId)));
    }),
  );

  it.effect("an agent on a device has no cloud sandbox to reset", () =>
    Effect.gen(function* () {
      const { userId, agent } = yield* openAgent;
      const db = yield* Database;
      yield* db
        .update(agentTable)
        .set({ machine: AGENT_MACHINE.DEVICE })
        .where(eq(agentTable.id, agent.id));

      const call = yield* standing(
        new Map([["Bearer owner", userId]]),
        scriptedSandbox(SANDBOX_STATE.STOPPED).layer,
      );

      const refused = yield* call(`/api/agents/${agent.id}/sandbox/reset`, "Bearer owner", {
        method: "POST",
      });

      assert.equal(refused.status, 400);
    }),
  );
});

it.layer(SUITE)("the agent terminals procedures", (it) => {
  it.effect(
    "the agent's member lists its shells and ports, and another account reads the agent as none",
    () =>
      Effect.gen(function* () {
        const { userId, agent, sessionId } = yield* openAgent;
        const stranger = yield* openGithubUser();
        const sandbox = scriptedSandbox(SANDBOX_STATE.RUNNING);

        const call = yield* standing(
          new Map([
            ["Bearer owner", userId],
            ["Bearer stranger", stranger],
          ]),
          sandbox.layer,
        );

        const listed = yield* call(terminalsOf(agent.id), "Bearer owner");
        const strangers = yield* call(terminalsOf(agent.id), "Bearer stranger");
        const ports = yield* call(portsOf(agent.id), "Bearer owner");
        const strangersPorts = yield* call(portsOf(agent.id), "Bearer stranger");

        assert.equal(listed.status, 200);
        assert.deepEqual(listed.body, { sandbox: SANDBOX_STATE.RUNNING, terminals: [SHELL] });
        assert.equal(strangers.status, 404);
        assert.deepEqual(ports, {
          status: 200,
          body: { running: true, ports: PORTS },
        });
        assert.equal(strangersPorts.status, 404);
        assert.deepEqual(sandbox.asked, [
          { what: "terminals", sessionId },
          { what: "ports", sessionId },
        ]);
      }),
  );

  it.effect(
    "an unsigned caller is refused before its input is read, so a malformed body still answers 401",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* openAgent;
        const sandbox = scriptedSandbox(SANDBOX_STATE.RUNNING);
        const call = yield* standing(new Map([["Bearer owner", userId]]), sandbox.layer);

        const unsigned = yield* call.bytes(terminalOf(agent.id, SHELL.id), undefined, {
          method: "PATCH",
          body: JSON.stringify({ name: 7 }),
        });

        const signed = yield* call.bytes(terminalOf(agent.id, SHELL.id), "Bearer owner", {
          method: "PATCH",
          body: JSON.stringify({ name: 7 }),
        });

        assert.deepEqual(unsigned, {
          status: 401,
          contentType: "application/json",
          cacheControl: null,
          text: '{"error":"invalid-token"}',
        });
        assert.equal(signed.status, 400);
        assert.equal(signed.text, '{"error":"invalid-request"}');
        assert.deepEqual(sandbox.asked, []);
      }),
  );

  it.effect(
    "a cloud agent's new terminal is refused before its sandbox is woken or started in",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* openAgent;
        const sandbox = scriptedSandbox(SANDBOX_STATE.STOPPED);
        const call = yield* standing(new Map([["Bearer owner", userId]]), sandbox.layer);

        const opened = yield* call(terminalsOf(agent.id), "Bearer owner", {
          method: "POST",
          body: {},
        });

        assert.deepEqual(opened, { status: 403, body: { error: "not-permitted" } });
        assert.deepEqual(sandbox.asked, []);
      }),
  );
});

it.layer(SUITE)("the workspace agents list", (it) => {
  it.effect(
    "a member narrows the list to the workspace's Managers, each with the first line of its instructions as what it owns, or to its coding agents, and a stranger reads the workspace as none",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        yield* updateManagerInstructionsCommitted(
          yield* memberDb(owner),
          manager.id,
          "## You own billing: invoices and Stripe.\nShip weekly.",
        );
        const coder = yield* openAgentOnOwnTask(owner, workspaceId);
        const sandbox = scriptedSandbox(SANDBOX_STATE.RUNNING);

        const call = yield* standing(
          new Map([
            ["Bearer owner", owner],
            ["Bearer stranger", stranger],
          ]),
          sandbox.layer,
        );

        const listed = (query: string, bearer = "Bearer owner") =>
          Effect.map(call(`/api/agents?workspaceId=${workspaceId}&${query}`, bearer), (read) => ({
            status: read.status,
            ids:
              read.status === 200
                ? read.body.agents.map((agent: { readonly id: string; readonly owns?: string }) =>
                    agent.owns === undefined ? agent.id : [agent.id, agent.owns],
                  )
                : read.body,
          }));

        expect(yield* listed("kind=manager")).toEqual({
          status: 200,
          ids: [[manager.id, "You own billing: invoices and Stripe."]],
        });
        expect(yield* listed("kind=coder")).toEqual({ status: 200, ids: [coder] });
        expect(yield* listed(`kind=manager&startedBy=${stranger}`)).toEqual({
          status: 200,
          ids: [],
        });
        expect(yield* listed("pullRequestNumber=7")).toEqual({
          status: 400,
          ids: { error: "invalid-request" },
        });
        expect(
          yield* listed("pullRequestRepository=acme/app&pullRequestNumber=2147483648"),
        ).toEqual({
          status: 400,
          ids: { error: "invalid-request" },
        });
        expect(yield* listed("kind=manager", "Bearer stranger")).toEqual({
          status: 404,
          ids: { error: "not-found" },
        });
      }),
  );
});

it.layer(SUITE)("a Manager's personal name", (it) => {
  it.effect(
    "is set, changed, and cleared by whoever reaches the Manager, at most 80 characters, and no stranger reads or changes it, nor does a coding agent take one",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const member = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, member, WORKSPACE_ROLE.MEMBER);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const coder = yield* openAgentOnOwnTask(owner, workspaceId);

        const call = yield* standing(
          new Map([
            ["Bearer owner", owner],
            ["Bearer member", member],
            ["Bearer stranger", stranger],
          ]),
          scriptedSandbox(SANDBOX_STATE.RUNNING).layer,
        );

        const named = (agentId: string, bearer: string, personalName: string | null) =>
          Effect.map(
            call(`/api/agents/${agentId}`, bearer, { method: "PATCH", body: { personalName } }),
            ({ status, body }) => [status, body.agent?.personalName],
          );

        const read = (bearer: string) =>
          Effect.map(call(`/api/agents/${manager.id}`, bearer), ({ status, body }) => [
            status,
            body.agent?.personalName,
          ]);

        const longest = "a".repeat(AGENT_BOUNDS.MAX_TITLE_CHARS);

        expect(yield* read("Bearer owner")).toEqual([200, undefined]);
        expect(yield* named(manager.id, "Bearer owner", "  Ada ")).toEqual([200, "Ada"]);
        expect(yield* named(manager.id, "Bearer stranger", "Taken")).toEqual([404, undefined]);
        expect(yield* named(manager.id, "Bearer stranger", null)).toEqual([404, undefined]);
        expect(yield* read("Bearer stranger")).toEqual([404, undefined]);
        expect(yield* named(manager.id, "Bearer owner", `${longest}a`)).toEqual([400, undefined]);
        expect(yield* read("Bearer member")).toEqual([200, "Ada"]);
        expect(yield* named(manager.id, "Bearer member", longest)).toEqual([200, longest]);
        expect(yield* named(manager.id, "Bearer owner", null)).toEqual([200, undefined]);
        expect(yield* named(manager.id, "Bearer owner", "Grace")).toEqual([200, "Grace"]);
        expect(yield* named(manager.id, "Bearer owner", "   ")).toEqual([200, undefined]);
        expect(yield* read("Bearer owner")).toEqual([200, undefined]);
        expect(yield* named(coder, "Bearer owner", "Ada")).toEqual([400, undefined]);
      }),
  );
});

it.layer(SUITE)("a manager's background", (it) => {
  it.effect(
    "is set, changed, and cleared by whoever reaches the manager, is one of the known kinds, and no stranger reads or changes it, nor a teammate a private manager's, nor does a coding agent take one",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const member = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, member, WORKSPACE_ROLE.MEMBER);
        yield* openWorkspace(stranger);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const closed = yield* openPrivateManager(owner, workspaceId);
        const coder = yield* openAgentOnOwnTask(owner, workspaceId);

        const call = yield* standing(
          new Map([
            ["Bearer owner", owner],
            ["Bearer member", member],
            ["Bearer stranger", stranger],
          ]),
          scriptedSandbox(SANDBOX_STATE.RUNNING).layer,
        );

        const drawn = (agentId: string, bearer: string, background: { kind: string } | null) =>
          Effect.map(
            call(`/api/agents/${agentId}`, bearer, { method: "PATCH", body: { background } }),
            ({ status, body }) => [status, body.agent?.background],
          );

        const read = (agentId: string, bearer: string) =>
          Effect.map(call(`/api/agents/${agentId}`, bearer), ({ status, body }) => [
            status,
            body.agent?.background,
          ]);

        const wash = { kind: MANAGER_BACKGROUND_KIND.WASH };
        const aurora = { kind: MANAGER_BACKGROUND_KIND.AURORA };

        expect(yield* read(manager.id, "Bearer owner")).toEqual([200, undefined]);
        expect(yield* drawn(manager.id, "Bearer owner", wash)).toEqual([200, wash]);
        expect(yield* drawn(manager.id, "Bearer stranger", aurora)).toEqual([404, undefined]);
        expect(yield* drawn(manager.id, "Bearer stranger", null)).toEqual([404, undefined]);
        expect(yield* read(manager.id, "Bearer stranger")).toEqual([404, undefined]);
        expect(yield* drawn(manager.id, "Bearer owner", { kind: "later" })).toEqual([
          400,
          undefined,
        ]);
        expect(yield* read(manager.id, "Bearer member")).toEqual([200, wash]);
        expect(yield* drawn(manager.id, "Bearer member", aurora)).toEqual([200, aurora]);
        expect(yield* drawn(manager.id, "Bearer owner", null)).toEqual([200, undefined]);
        expect(yield* read(manager.id, "Bearer owner")).toEqual([200, undefined]);

        expect(yield* drawn(closed.id, "Bearer owner", wash)).toEqual([200, wash]);
        expect(yield* drawn(closed.id, "Bearer member", aurora)).toEqual([404, undefined]);
        expect(yield* read(closed.id, "Bearer member")).toEqual([404, undefined]);
        expect(yield* read(closed.id, "Bearer owner")).toEqual([200, wash]);

        expect(yield* drawn(coder, "Bearer owner", wash)).toEqual([400, undefined]);
      }),
  );
});

it.layer(SUITE)("a Manager's API key source", (it) => {
  it.effect(
    "stays its owner's until its owner or a workspace admin switches it, and no other member, stranger, or coding agent can",
    () =>
      Effect.gen(function* () {
        const owner = yield* openGithubUser();
        const admin = yield* openGithubUser();
        const member = yield* openGithubUser();
        const stranger = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, admin, WORKSPACE_ROLE.ADMIN);
        yield* joinWorkspace(workspaceId, member, WORKSPACE_ROLE.MEMBER);
        const owned = yield* openManagerAgent(owner, workspaceId);
        const members = yield* openManagerAgent(member, workspaceId);
        const coder = yield* openAgentOnOwnTask(owner, workspaceId);

        const call = yield* standing(
          new Map([
            ["Bearer owner", owner],
            ["Bearer admin", admin],
            ["Bearer member", member],
            ["Bearer stranger", stranger],
          ]),
          scriptedSandbox(SANDBOX_STATE.RUNNING).layer,
        );

        const { OWNER, WORKSPACE } = AGENT_CREDENTIAL_SOURCE;

        const switched = (agentId: string, bearer: string, credentialSource: string) =>
          Effect.map(
            call(`/api/agents/${agentId}`, bearer, {
              method: "PATCH",
              body: { credentialSource },
            }),
            ({ status, body }) => [status, body.agent?.credentialSource ?? OWNER],
          );

        expect(yield* switched(owned.id, "Bearer member", WORKSPACE)).toEqual([403, OWNER]);
        expect(yield* switched(owned.id, "Bearer stranger", WORKSPACE)).toEqual([404, OWNER]);
        expect(yield* switched(coder, "Bearer owner", WORKSPACE)).toEqual([400, OWNER]);
        expect(yield* switched(owned.id, "Bearer admin", WORKSPACE)).toEqual([200, WORKSPACE]);
        expect(yield* switched(owned.id, "Bearer owner", OWNER)).toEqual([200, OWNER]);
        expect(yield* switched(members.id, "Bearer member", WORKSPACE)).toEqual([200, WORKSPACE]);
      }),
  );
});
