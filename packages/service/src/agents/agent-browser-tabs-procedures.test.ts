import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { upsertBrowserTab } from "@repo/database/models/agent-browser-tabs";
import { createAgent } from "@repo/database/models/agent-store";
import { recordRepositoryReads } from "@repo/database/models/github-repository-reads";
import { saveGitHubToken } from "@repo/database/models/github-token-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { user } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { createTask, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import {
  AGENT_BROWSER_TAB_OPENER,
  type AgentBrowserTab,
  agentBrowserTabAnswerSchema,
  agentBrowserTabOf,
  agentBrowserTabsAnswerSchema,
  type BrowserTabsPlace,
} from "@repo/features/agent-browser-tab-wire";
import { nextBrowserTabLapse, TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { orderedLiveRows } from "@repo/features/live-read";
import { SandboxRegistry } from "@repo/sandbox";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { eq } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { recordingProductAnalytics } from "../events/server-events.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { agentBrowserTabsRead, taskBrowserTabsRead } from "../live/reads/browser-tabs.js";
import type { WebServices } from "../runtime.js";
import {
  FAKE_IMAGE,
  type FakeCdpPeer,
  fakeCdpDialer,
  fakeCdpPeer,
  fakeSandboxApi,
  noSandboxBrowserLayer,
} from "../testing/agent-browser-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { agentBrowserTabsProcedures } from "./agent-browser-tabs-procedures.js";
import { AgentBrowser, agentBrowserOver } from "./browser/agent-browser.js";

const ORIGIN = "https://app.test";

const TOKEN_REPOSITORY = "octo-member/side";

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

const openAccount = Effect.gen(function* () {
  const id = `user-${randomUUID()}`;
  yield* Database.use((db) =>
    db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` }),
  );

  return id;
});

const keepReadingToken = (userId: string) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const sealedToken = `sealed-${randomUUID()}`;
    yield* saveGitHubToken(
      yield* memberDb(userId),
      { keyVersion: 1, sealedDataKey: "sealed-key", sealedToken },
      { hint: "fixture…abcd", githubUserId: "4242", githubLogin: "octo-member", expiresAt: null },
      now,
    );
    yield* recordRepositoryReads(
      yield* memberDb(userId),
      sealedToken,
      [{ repository: TOKEN_REPOSITORY, readable: true }],
      now,
    );
  });

const openTask = Effect.gen(function* () {
  const [starter, teammate, reader, outsider] = [
    yield* openAccount,
    yield* openAccount,
    yield* openAccount,
    yield* openAccount,
  ];

  const workspace = yield* openWorkspace(starter);
  yield* joinWorkspace(workspace, teammate);
  yield* joinWorkspace(workspace, reader);
  yield* openWorkspace(outsider);
  yield* keepReadingToken(reader);

  const { id: taskId } = yield* createTask(starter, {
    organizationId: workspace,
    name: "Checkout",
  });

  const startAgent = (
    repository: string,
    githubAccess: typeof GITHUB_ACCESS.APP | typeof GITHUB_ACCESS.TOKEN,
  ) =>
    Effect.map(
      createAgent(starter, {
        taskId,
        descriptionSnapshot: "# Checkout",
        prompt: null,
        idempotencyKey: randomUUID(),
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        repository,
        githubAccess,
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      }),
      (started) => Option.getOrThrow(started).agent,
    );

  const coder = yield* startAgent("acme/shop", GITHUB_ACCESS.APP);
  const tokenCoder = yield* startAgent(TOKEN_REPOSITORY, GITHUB_ACCESS.TOKEN);

  const open = (conversationId: string, address: string) =>
    upsertBrowserTab({
      conversationId,
      targetId: randomUUID(),
      address,
      title: address,
      openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
    });

  const coderTab = yield* open(coder.conversationId, "http://localhost:3000/");
  yield* TestClock.adjust("1 second");
  const tokenTab = yield* open(tokenCoder.conversationId, "https://side.test/");

  const bearers = new Map(
    [starter, teammate, reader, outsider].map((id) => [`Bearer ${id}`, id] as const),
  );

  const ask = (request: Request, agentBrowser: Layer.Layer<AgentBrowser> = noSandboxBrowserLayer) =>
    answer(bearers, request, agentBrowser);

  return {
    starter,
    teammate,
    reader,
    outsider,
    workspace,
    taskId,
    coder,
    tokenCoder,
    coderTab,
    tokenTab,
    ask,
  };
});

const ANALYTICS = recordingProductAnalytics();

const answer = (
  bearers: ReadonlyMap<string, string>,
  request: Request,
  agentBrowser: Layer.Layer<AgentBrowser>,
) =>
  Effect.gen(function* () {
    // SAFETY: the procedures yield the database, the clock and the analytics alone, which the test's own context holds.
    const services = (yield* Effect.context<never>().pipe(
      Effect.provide(ANALYTICS.layer),
    )) as Context.Context<WebServices>;

    const handle = hostedFetchAsClient({
      agentBrowserTabs: agentBrowserTabsProcedures({
        resolveUserId: (incoming) =>
          Effect.succeed(
            Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
          ),
        agentBrowser,
      }),
    });

    const response = yield* Effect.promise(() => handle(request, services));
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

function request(userId: string | undefined, path: string, method = "GET") {
  return new Request(new URL(path, ORIGIN), {
    method,
    headers: userId === undefined ? {} : { authorization: `Bearer ${userId}` },
  });
}

const tabsPath = (taskId: string) => `/api/tasks/${taskId}/browser-tabs`;

const agentTabsPath = (agentId: string) => `/api/agents/${agentId}/browser-tabs`;

const SESSION = "wrun_open_tab_fixture";

function agentOpenRequest(userId: string, agentId: string, address: string) {
  return new Request(new URL(agentTabsPath(agentId), ORIGIN), {
    method: "POST",
    headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
    body: JSON.stringify({ address }),
  });
}

const runAgent = (agent: { readonly userId: string; readonly conversationId: string }) =>
  Effect.flatMap(DateTime.nowAsDate, (now) =>
    claimRuntimeSession(
      { userId: agent.userId, conversationId: agent.conversationId },
      SESSION,
      now,
    ),
  );

const openedAddresses = (peer: FakeCdpPeer) =>
  Effect.map(peer.pages, (pages) =>
    pages.map((page) => page.url).filter((url) => url !== "about:blank"),
  );

const runningBrowser = Effect.gen(function* () {
  const peer = yield* fakeCdpPeer();
  const sandbox = fakeSandboxApi({ status: "running", sessionId: SESSION });

  return {
    peer,
    layer: Layer.succeed(
      AgentBrowser,
      agentBrowserOver(
        fakeCdpDialer(peer),
        FAKE_IMAGE,
        Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
      ),
    ),
  };
});

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const liveTabsOf = (reader: string, place: BrowserTabsPlace) =>
  Effect.gen(function* () {
    const { tabs } = Option.getOrThrow(
      "taskId" in place
        ? taskBrowserTabsRead.statements({ userId: reader, id: place.taskId })
        : agentBrowserTabsRead.statements({ userId: reader, id: place.agentId }),
    );

    const rows = yield* Schema.decodeUnknownEffect(TASK_BROWSER_TABS_READ.rows)({
      tabs: yield* runLive(tabs),
    });

    const now = (yield* DateTime.nowAsDate).getTime();

    const listed = orderedLiveRows(TASK_BROWSER_TABS_READ.parts.tabs, rows.tabs);

    return {
      tabs: listed.map((line) => agentBrowserTabOf(line, now)),
      lapse: nextBrowserTabLapse(rows, now),
    };
  });

const driverPath = (taskId: string, tabId: string) => `${tabsPath(taskId)}/${tabId}/driver`;

const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

function tabsOf(answered: Answer): readonly AgentBrowserTab[] {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(agentBrowserTabsAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success.tabs;
}

function tabOf(answered: Answer): AgentBrowserTab {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(agentBrowserTabAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success.tab;
}

it.layer(getTestDB())("a task's Browser tabs route", (it) => {
  it.effect(
    "a tab of a coding agent on its starter's token is driven by its starter, and a task or tab out of reach is not found",
    () =>
      Effect.gen(function* () {
        const task = yield* openTask;
        const { starter, teammate, outsider, taskId, coder, tokenCoder } = task;
        const { coderTab, tokenTab, ask } = task;

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        const listedTo = (userId: string) =>
          Effect.map(ask(request(userId, tabsPath(taskId))), (answered) =>
            tabsOf(answered).map((tab) => [tab.id, tab.agentId]),
          );

        assert.deepEqual(yield* listedTo(starter), [
          [coderTab.id, coder.id],
          [tokenTab.id, tokenCoder.id],
        ]);
        assert.deepEqual(yield* listedTo(teammate), [[coderTab.id, coder.id]]);
        assert.deepEqual(yield* ask(request(starter, tabsPath(randomUUID()))), notFound);
        assert.deepEqual(
          yield* ask(request(teammate, driverPath(taskId, tokenTab.id), "POST")),
          notFound,
        );
        assert.equal(
          tabOf(yield* ask(request(starter, driverPath(taskId, tokenTab.id), "POST"))).driver
            ?.userId,
          starter,
        );
        assert.deepEqual(yield* ask(request(outsider, tabsPath(taskId))), notFound);
        assert.deepEqual(
          yield* ask(request(outsider, driverPath(taskId, coderTab.id), "POST")),
          notFound,
        );
        assert.deepEqual(yield* ask(request(starter, tabsPath("not-a-task"))), notFound);
        assert.deepEqual(
          yield* ask(request(starter, driverPath(taskId, randomUUID()), "POST")),
          notFound,
        );
        assert.deepEqual(
          yield* ask(request(undefined, tabsPath(taskId))),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
      }),
  );
  it.effect(
    "a teammate who reaches an agent but not its task on its starter's own token lists, follows, and opens none of its tabs",
    () =>
      Effect.gen(function* () {
        const { starter, teammate, taskId, coder, coderTab, ask } = yield* openTask;
        yield* Database.use((db) =>
          db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, taskId)),
        );
        yield* runAgent(coder);
        const { peer, layer } = yield* runningBrowser;
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        assert.deepEqual(
          tabsOf(yield* ask(request(starter, agentTabsPath(coder.id)))).map((tab) => tab.id),
          [coderTab.id],
        );
        assert.deepEqual(yield* ask(request(teammate, agentTabsPath(coder.id))), notFound);
        assert.deepEqual((yield* liveTabsOf(teammate, { agentId: coder.id })).tabs, []);
        assert.deepEqual(
          yield* ask(agentOpenRequest(teammate, coder.id, "https://shop.test/login"), layer),
          notFound,
        );
        assert.deepEqual(yield* openedAddresses(peer), []);
      }),
  );
});
