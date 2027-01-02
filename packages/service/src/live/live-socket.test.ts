import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeMemberPreferences } from "@repo/database/models/account-store";
import { createAgent } from "@repo/database/models/agent-store";
import { writePin } from "@repo/database/models/user-pin-store";
import { messages as messageTable } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { SyncListener } from "@repo/database/sync/listener";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openTaskAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { USER_PIN_TARGET } from "@repo/database/user-pin-vocabulary";
import { ACCOUNT_PREFERENCES_READ } from "@repo/features/account-preferences-live";
import { AGENT_TRANSCRIPT_READ } from "@repo/features/agent-transcript-live";
import { AGENT_CURSOR_START } from "@repo/features/agent-wire";
import {
  LIVE_POLL,
  LIVE_READ_HOLD,
  LIVE_SOCKET,
  LIVE_USER_QUERY,
  type LiveSocketAnswer,
  type LiveSocketAsk,
  type LiveSocketClientFrame,
  type LiveSocketWake,
  liveDigestOf,
  liveSocketAnswerSchema,
  liveSocketWakeSchema,
} from "@repo/features/live-wire";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { MESSAGE_ROLE } from "@repo/wire";
import {
  Array as Arr,
  Cause,
  Context,
  Deferred,
  Duration,
  Effect,
  Layer,
  Logger,
  Option,
  Queue,
  References,
  Schema,
  type Scope,
  Stream,
} from "effect";
import type { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect, vi } from "vitest";
import { WebSocket } from "ws";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { RELAY_UPGRADE_STATUS, type RelayCredential } from "../http/relay-upgrade.js";
import type { VoiceFrame, VoiceSocket } from "../http/socket.js";
import { sentryLogger } from "../observability/sentry.js";
import type { HostedFetch } from "../orpc/handler.js";
import type { WebServices } from "../runtime.js";
import { syncHub } from "../sync/hub.js";
import { Sync } from "../sync/watch.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { recordingSentry, sentOfType } from "../testing/sentry-transport.js";
import { changesSent } from "../testing/sync-wakes.js";
import { liveProcedures } from "./live-procedures.js";
import {
  answerLiveSocket,
  type LiveSocketOptions,
  liveSocketServer,
  standLiveSocket,
} from "./live-socket.js";

const ORIGIN = "https://app.test";

const bearerUserId = (request: Request) => {
  const authorization = request.headers.get("authorization") ?? "";

  return Effect.succeed(
    authorization.startsWith("Bearer ") ? Option.some(authorization.slice(7)) : Option.none(),
  );
};

function readOf(path: string, forUser: string, query: Record<string, string> = {}): string {
  return `${path}?${new URLSearchParams({ ...query, [LIVE_USER_QUERY]: forUser })}`;
}

const hostSocket = Effect.gen(function* () {
  const inbound = yield* Queue.make<VoiceFrame, Cause.Done>();
  const sent = yield* Queue.make<string>();

  const socket: VoiceSocket = {
    next: Queue.take(inbound).pipe(
      Effect.map((frame): Option.Option<VoiceFrame> => Option.some(frame)),
      Effect.catchTag("Done", () => Effect.succeed(Option.none<VoiceFrame>())),
    ),
    frames: Stream.fromQueue(inbound),
    send: (frame) => ("text" in frame ? Effect.asVoid(Queue.offer(sent, frame.text)) : Effect.void),
    close: () => Queue.end(inbound),
  };

  return {
    socket,
    ask: (ask: LiveSocketClientFrame) => Queue.offer(inbound, { text: JSON.stringify(ask) }),
    wake: Effect.map(
      Queue.take(sent),
      (text): LiveSocketWake => Schema.decodeUnknownSync(liveSocketWakeSchema)(JSON.parse(text)),
    ),
    answer: Effect.map(
      Queue.take(sent),
      (text): LiveSocketAnswer =>
        Schema.decodeUnknownSync(liveSocketAnswerSchema)(JSON.parse(text)),
    ),
  };
});

const ROW_ID = Schema.Struct({ id: Schema.String });

const PREFERRED = Schema.Struct({ agentEffort: Schema.String });

const UNHELD = { [LIVE_POLL.HOLD]: LIVE_POLL.UNHELD };

const pushingService = Effect.fnUntraced(function* (opening: Effect.Effect<void> = Effect.void) {
  const payloads = yield* Queue.unbounded<string>();

  const listener = Layer.succeed(SyncListener, {
    listen: Effect.as(opening, {
      payloads: Stream.fromQueue(payloads),
      notify: (payload: string) => Effect.as(Queue.offer(payloads, payload), 0),
    }),
  });

  const sync = Context.get(yield* Layer.build(Layer.provide(syncHub, listener)), Sync);
  const context = yield* Effect.context<SqlClient.SqlClient | Database>();

  const live = hostedFetchAsClient({
    live: liveProcedures({
      resolveUserId: bearerUserId,
      workspaces: yield* fakeWorkspaceSeams,
    }),
  });

  let whileAnswering = Effect.void;

  const fetch: HostedFetch = async (request, services) => {
    const response = await live(request, services);
    await Effect.runPromise(whileAnswering);

    return response;
  };

  const notify = (topics: readonly SyncTopic[], x: string) =>
    Effect.asVoid(Queue.offer(payloads, JSON.stringify({ t: topics, x })));

  const connected = Effect.fnUntraced(function* (userId: string) {
    const host = yield* hostSocket;

    yield* Effect.forkScoped(
      answerLiveSocket(
        host.socket,
        { bearer: `Bearer ${userId}` },
        {
          fetch,
          // SAFETY: the live procedures read only the store and the hub of the web runtime's services.
          services: Context.add(context, Sync, sync) as Context.Context<WebServices>,
          origin: ORIGIN,
          flush: Effect.void,
        },
      ),
    );

    const answerOf = Effect.fnUntraced(function* (ask: LiveSocketAsk) {
      yield* host.ask(ask);
      const answer = yield* host.answer;
      assert.equal(answer.id, ask.id);

      return answer;
    });

    const statusOf = (ask: LiveSocketAsk) => Effect.map(answerOf(ask), ({ status }) => status);

    return { ...host, answerOf, statusOf };
  });

  return {
    connected,
    notified: (topics: readonly SyncTopic[], x: string) =>
      Effect.andThen(notify(topics, x), TestClock.adjust("200 millis")),
    notifyWhileAnswering: (topics: readonly SyncTopic[], x: string) =>
      Effect.sync(() => {
        whileAnswering = notify(topics, x);
      }),
  };
});

function listedTasks(answer: LiveSocketAnswer): readonly string[] {
  const listed = Schema.decodeUnknownSync(TASK_LIST_READ.answer)(JSON.parse(answer.body));

  const rows = Schema.decodeUnknownSync(TASK_LIST_READ.rows)({
    tasks: listed.queries.tasks.rows,
    agents: listed.queries.agents.rows,
    issues: listed.queries.issues?.rows,
  });

  return rows.tasks.map((task) => task.id);
}

it.layer(getTestDB())("the live socket", (it) => {
  it.effect(
    "each socket's asks are answered under their ids as the polls of the account its upgrade named",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const dana = yield* openAccount;
          const eli = yield* openAccount;
          const danaTask = yield* startTask(dana, { name: "Teammate invitations" });
          const eliTask = yield* startTask(eli, { name: "Billing export" });
          const context = yield* Effect.context<SqlClient.SqlClient | Database>();

          const answerer = {
            fetch: hostedFetchAsClient({
              live: liveProcedures({
                resolveUserId: bearerUserId,
                workspaces: yield* fakeWorkspaceSeams,
              }),
            }),
            // SAFETY: the live procedures read only the store of the web runtime's services.
            services: context as Context.Context<WebServices>,
            origin: ORIGIN,
            flush: Effect.void,
          };

          const danaHost = yield* hostSocket;
          const eliHost = yield* hostSocket;
          yield* Effect.forkScoped(
            answerLiveSocket(danaHost.socket, { bearer: `Bearer ${dana}` }, answerer),
          );
          yield* Effect.forkScoped(
            answerLiveSocket(eliHost.socket, { bearer: `Bearer ${eli}` }, answerer),
          );

          yield* danaHost.ask({ id: 1, path: readOf("/api/live/tasks", dana) });
          yield* eliHost.ask({ id: 1, path: readOf("/api/live/tasks", eli) });

          const [danaTasks, eliTasks] = yield* Effect.all([danaHost.answer, eliHost.answer], {
            concurrency: "unbounded",
          });

          assert.deepEqual(
            [danaTasks.id, danaTasks.status, listedTasks(danaTasks)],
            [1, HOSTED_HTTP_STATUS.OK, [danaTask.id]],
          );
          assert.deepEqual(
            [eliTasks.id, eliTasks.status, listedTasks(eliTasks)],
            [1, HOSTED_HTTP_STATUS.OK, [eliTask.id]],
          );

          yield* danaHost.ask({ id: 2, path: readOf("/api/live/tasks", eli) });
          assert.deepEqual(
            yield* danaHost.answer,
            {
              id: 2,
              status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
              body: JSON.stringify({ error: HOSTED_API_ERROR.INVALID_TOKEN }),
            },
            "a read naming another account is signed out",
          );
          yield* danaHost.ask({
            id: 3,
            path: readOf("/api/live/task-record", dana, { id: eliTask.id }),
          });
          const record = yield* danaHost.answer;
          assert.deepEqual(
            [record.id, record.status],
            [3, HOSTED_HTTP_STATUS.NOT_FOUND],
            "another account's task is not found",
          );
        }),
      ),
  );

  it.effect(
    "a watched one-shot read is pushed one wake for its topics, unless it is unwatched first",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const dana = yield* openAccount;
          const task = yield* startTask(dana, { name: "Teammate invitations" });
          const { connected, notified, notifyWhileAnswering } = yield* pushingService();
          const host = yield* connected(dana);
          const unwatching = yield* connected(dana);
          const record = readOf("/api/live/task-record", dana, { ...UNHELD, id: task.id });
          const tasks = readOf("/api/live/tasks", dana, { ...UNHELD, [LIVE_POLL.SYNC]: "" });

          assert.equal(yield* host.statusOf({ id: 1, path: record, watch: 4 }), 200);
          assert.equal(yield* host.statusOf({ id: 2, path: tasks, watch: 5 }), 200);
          assert.equal(yield* unwatching.statusOf({ id: 1, path: record }), 200);

          yield* notified([[TOPIC.TASK, task.id]], "9");
          assert.deepEqual(yield* host.wake, { wake: [4], x: "9" });
          assert.equal(yield* host.statusOf({ id: 3, path: record, watch: 4 }), 200);

          yield* notified([[TOPIC.ACCOUNT_ACCESS, dana]], "10");
          const both = yield* host.wake;
          assert.deepEqual(
            [both.wake.toSorted(), both.x],
            [[4, 5], "10"],
            "what moves the reader's own access wakes every watch, in one frame",
          );

          yield* notified(
            [
              [TOPIC.TASK, task.id],
              [TOPIC.WORKSPACE, task.workspaceId],
            ],
            "11",
          );
          assert.equal(
            yield* host.statusOf({ id: 4, path: record, watch: 4 }),
            200,
            "a woken watch hears nothing more until its read is admitted again",
          );
          assert.equal(yield* host.statusOf({ id: 5, path: tasks, watch: 5 }), 200);

          yield* host.ask({ unwatch: 4 });
          yield* notified([[TOPIC.ACCOUNT, dana]], "12");
          assert.deepEqual(yield* host.wake, { wake: [5], x: "12" });

          assert.equal(
            yield* unwatching.statusOf({ id: 2, path: record }),
            200,
            "a socket that watches nothing is sent its answers alone",
          );

          yield* notifyWhileAnswering([[TOPIC.TASK, task.id]], "13");
          assert.equal(yield* host.statusOf({ id: 6, path: record, watch: 4 }), 200);
          yield* TestClock.adjust("200 millis");
          assert.deepEqual(
            yield* host.wake,
            { wake: [4], x: "13" },
            "a write that lands while the read is answered is not missed",
          );
        }),
      ),
  );

  it.effect(
    "a watched query read past its digest, asked not to hold, is answered at once, without rows until a write wakes it",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const dana = yield* openAccount;
          const workspaceId = yield* openWorkspace(dana);

          const prefer = (effort: string) =>
            Effect.flatMap(memberDb(dana), (db) =>
              writeMemberPreferences(db, workspaceId, {
                agent: { model: "anthropic/claude-opus-5.5", effort },
              }),
            );

          yield* prefer("high");
          const { connected, notified } = yield* pushingService();
          const host = yield* connected(dana);

          const asked = Effect.fnUntraced(function* (id: number, after?: string) {
            const path = readOf("/api/live/account-preferences", dana, {
              ...UNHELD,
              workspaceId,
              ...(after === undefined ? undefined : { [LIVE_POLL.AFTER]: after }),
            });

            const { status, body } = yield* host.answerOf({ id, path, watch: 4 });
            assert.equal(status, HOSTED_HTTP_STATUS.OK);

            const { queries } = Schema.decodeUnknownSync(ACCOUNT_PREFERENCES_READ.answer)(
              JSON.parse(body),
            );

            return { queries, digest: liveDigestOf(queries) ?? assert.fail("no digest") };
          });

          const first = yield* asked(1);
          const unmoved = yield* asked(2, first.digest);
          assert.equal(unmoved.digest, first.digest);

          for (const part of Object.values(unmoved.queries)) assert.equal(part.rows, undefined);

          yield* prefer("low");
          yield* notified([[TOPIC.ACCOUNT, dana]], "9");
          assert.deepEqual(yield* host.wake, { wake: [4], x: "9" });

          const moved = yield* asked(3, first.digest);
          assert.notEqual(moved.digest, first.digest);
          const [row] = moved.queries.preferences.rows ?? [];
          assert.equal(Schema.decodeUnknownSync(PREFERRED)(row).agentEffort, "low");
        }),
      ),
  );

  it.effect(
    "a watched transcript read past its cursor, asked not to hold, is answered at once, with the lines written since",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const dana = yield* openAccount;
          const task = yield* startTask(dana, { name: "Teammate invitations" });

          const { agent } = Option.getOrThrow(
            yield* createAgent(dana, {
              taskId: task.id,
              idempotencyKey: randomUUID(),
              model: "anthropic/claude-opus-5.5",
              effort: "high",
              repository: "acme/relay",
              descriptionSnapshot: "# Teammate invitations\n",
              prompt: null,
              runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            }),
          );

          const { connected, notified } = yield* pushingService();
          const host = yield* connected(dana);

          const asked = Effect.fnUntraced(function* (
            id: number,
            past: { readonly cursor: string; readonly after?: string },
          ) {
            const path = readOf("/api/live/agent-transcript", dana, {
              ...UNHELD,
              ...past,
              id: agent.id,
            });

            const { status, body } = yield* host.answerOf({ id, path, watch: 4 });
            assert.equal(status, HOSTED_HTTP_STATUS.OK);

            const { queries } = Schema.decodeUnknownSync(AGENT_TRANSCRIPT_READ.answer)(
              JSON.parse(body),
            );

            return {
              window: queries.window,
              after: liveDigestOf(queries) ?? assert.fail("no digest"),
              cursor: queries.window.cursor?.next ?? assert.fail("no cursor"),
            };
          });

          const first = yield* asked(1, { cursor: AGENT_CURSOR_START });
          const past = { cursor: first.cursor, after: first.after };
          const unmoved = yield* asked(2, past);

          assert.deepEqual(
            [unmoved.window.rows, unmoved.window.cursor],
            [undefined, { past: first.cursor, next: first.cursor }],
          );

          const messageId = randomUUID();

          yield* Database.use((db) =>
            db.insert(messageTable).values({
              id: messageId,
              userId: dana,
              conversationId: agent.conversationId,
              seq: 1,
              clientId: randomUUID(),
              role: MESSAGE_ROLE.ASSISTANT,
              parts: [],
              placedAt: new Date(0),
            }),
          );
          yield* notified([[TOPIC.CONVERSATION, agent.conversationId]], "9");
          assert.deepEqual(yield* host.wake, { wake: [4], x: "9" });

          const { window } = yield* asked(3, past);
          assert.equal(window.cursor?.past, first.cursor);
          assert.deepEqual(
            window.rows?.map((row) => Schema.decodeUnknownSync(ROW_ID)(row).id),
            [messageId],
          );
        }),
      ),
  );

  it.effect(
    "a watched read is answered while the sync listener is still opening, and woken once it is up",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const dana = yield* openAccount;
          const task = yield* startTask(dana, { name: "Teammate invitations" });
          const opening = yield* Deferred.make<void>();
          const { connected, notified } = yield* pushingService(Deferred.await(opening));
          const host = yield* connected(dana);
          const record = readOf("/api/live/task-record", dana, { ...UNHELD, id: task.id });

          assert.equal(yield* host.statusOf({ id: 1, path: record, watch: 4 }), 200);

          yield* Deferred.succeed(opening, undefined);
          yield* TestClock.adjust("200 millis");
          assert.deepEqual(
            yield* host.wake,
            { wake: [4] },
            "a write the opening listener could not hear is not missed",
          );

          assert.equal(yield* host.statusOf({ id: 2, path: record, watch: 4 }), 200);
          yield* notified([[TOPIC.TASK, task.id]], "9");
          assert.deepEqual(yield* host.wake, { wake: [4], x: "9" });
        }),
      ),
  );

  it.effect("a watch sleeps through its reader's other writes and wakes once they lose reach", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const dana = yield* openAccount;
        const eli = yield* openAccount;
        const shared = yield* startTask(dana, { name: "Payroll" });
        yield* joinWorkspace(shared.workspaceId, eli);
        const agentId = yield* openTaskAgent(dana, shared.workspaceId, shared.id);
        const own = yield* startTask(eli, { name: "Billing export" });
        const eliDb = yield* memberDb(eli);

        const { connected, notified } = yield* pushingService();
        const host = yield* connected(eli);

        const transcript = readOf("/api/live/agent-transcript", eli, {
          ...UNHELD,
          id: agentId,
          cursor: AGENT_CURSOR_START,
        });

        assert.equal(yield* host.statusOf({ id: 1, path: transcript, watch: 4 }), 200);
        yield* TestClock.adjust("200 millis");
        assert.deepEqual(yield* host.wake, { wake: [4] }, "the listener coming up wakes it once");
        assert.equal(yield* host.statusOf({ id: 2, path: transcript, watch: 4 }), 200);

        const listening = yield* (yield* SyncListener).listen;

        yield* writePin(eliDb, USER_PIN_TARGET.TASK, own.id, { pinned: true, now: new Date(0) });
        yield* writeMemberPreferences(eliDb, shared.workspaceId, {
          agent: { model: "anthropic/claude-opus-5.5", effort: "low" },
        });
        yield* startTask(eli, { name: "Unrelated" });
        const others = (yield* changesSent(listening)).flatMap(({ t }) => t);
        assert.ok(others.some(([kind, id]) => kind === TOPIC.ACCOUNT && id === eli));
        yield* notified(others, "9");

        yield* leaveWorkspace(shared.workspaceId, eli);
        const left = (yield* changesSent(listening)).flatMap(({ t }) => t);
        yield* notified(left, "10");

        assert.deepEqual(yield* host.wake, { wake: [4], x: "10" });
        assert.equal(
          yield* host.statusOf({ id: 3, path: transcript, watch: 4 }),
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );
      }),
    ),
  );

  it.effect("a read refused or of another's workspace is never woken by it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const dana = yield* openAccount;
        const eli = yield* openAccount;
        const danaTask = yield* startTask(dana, { name: "Payroll" });
        const eliTask = yield* startTask(eli, { name: "Billing export" });
        const { connected, notified } = yield* pushingService();
        const host = yield* connected(eli);

        const recordOf = (id: string) => readOf("/api/live/task-record", eli, { ...UNHELD, id });

        const refusals = [
          { path: recordOf(danaTask.id), status: HOSTED_HTTP_STATUS.NOT_FOUND },
          {
            path: readOf("/api/live/tasks", dana, UNHELD),
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          },
        ];

        for (const { path, status } of refusals) {
          assert.equal(yield* host.statusOf({ id: 1, path: recordOf(eliTask.id), watch: 1 }), 200);
          assert.equal(yield* host.statusOf({ id: 2, path, watch: 1 }), status);
        }

        for (const path of ["/api/live/automations", "/api/live/automation-workspace-runs"]) {
          const query = { ...UNHELD, workspaceId: danaTask.workspaceId };
          assert.equal(
            yield* host.statusOf({ id: 3, path: readOf(path, eli, query), watch: 2 }),
            200,
          );
          yield* notified(
            [
              [TOPIC.TASK, danaTask.id],
              [TOPIC.TASK, eliTask.id],
              [TOPIC.ACCOUNT, dana],
              [TOPIC.WORKSPACE, danaTask.workspaceId],
              [TOPIC.WORKSPACE_AUTOMATIONS, danaTask.workspaceId],
            ],
            "20",
          );
        }

        yield* notified([[TOPIC.ACCOUNT, eli]], "21");
        assert.deepEqual(yield* host.wake, { wake: [2], x: "21" });
      }),
    ),
  );
});

it.effect("a handler that throws answers 500 and logs its kind and path once", () => {
  const logged: unknown[] = [];

  const recorder = Logger.make(({ fiber, message }) => {
    logged.push([message, fiber.getRef(References.CurrentLogAnnotations)]);
  });

  return Effect.scoped(
    Effect.gen(function* () {
      const host = yield* hostSocket;

      yield* Effect.forkScoped(
        answerLiveSocket(
          host.socket,
          { bearer: "Bearer user-dana" },
          {
            fetch: () => Promise.reject(new TypeError("private words")),
            // SAFETY: the handler throws before it reads any service of the web runtime's.
            services: Context.empty() as Context.Context<WebServices>,
            origin: ORIGIN,
            flush: Effect.void,
          },
        ),
      );
      yield* host.ask({ id: 1, path: readOf("/api/live/tasks", "user-dana") });

      expect(yield* host.answer).toEqual({
        id: 1,
        status: HOSTED_HTTP_STATUS.INTERNAL_ERROR,
        body: "",
      });
      expect(logged).toEqual([
        [
          ["a live socket ask failed"],
          { path: "/api/live/tasks", status: 500, durationMs: 0, kind: "TypeError" },
        ],
      ]);
    }),
  ).pipe(Effect.provide(Logger.layer([recorder])));
});

const DANA = "user-dana";

const IOS_BEARER = "Bearer ios-token-of-dana";
const DANA_COOKIE = "__Secure-better-auth.session_token=session-of-dana";

const IOS_ORIGIN = "http://localhost";

const credentialEcho: HostedFetch = (request) =>
  Promise.resolve(
    new Response(
      JSON.stringify({
        authorization: request.headers.get("authorization"),
        cookie: request.headers.get("cookie"),
      }),
      { status: HOSTED_HTTP_STATUS.OK },
    ),
  );

const decodeEcho = Schema.decodeUnknownSync(
  Schema.Struct({
    authorization: Schema.NullOr(Schema.String),
    cookie: Schema.NullOr(Schema.String),
  }),
);

const standingSocket = (
  resolveUserId: LiveSocketOptions["resolveUserId"],
  fetch: HostedFetch = credentialEcho,
  upgrading: (socket: Duplex) => void = () => undefined,
  flush: Effect.Effect<void> = Effect.void,
) =>
  Effect.gen(function* () {
    const relay = liveSocketServer();
    relay.server.on("upgrade", (_request, socket) => upgrading(socket));
    yield* Effect.acquireRelease(
      Effect.promise(async () => {
        relay.server.listen(0, "127.0.0.1");
        await once(relay.server, "listening");
      }),
      () =>
        Effect.sync(() => {
          relay.server.closeAllConnections();
          relay.server.close();
        }),
    );
    yield* standLiveSocket({
      server: relay,
      ownOrigins: new Set([ORIGIN]),
      resolveUserId,
      fetch,
      origin: ORIGIN,
      flush,
    }).pipe(
      Effect.provide(
        // SAFETY: the echo answers every ask from its request alone and reads no service of the web runtime's.
        Context.empty() as Context.Context<WebServices>,
      ),
    );
    // SAFETY: a listening TCP server answers its bound address as AddressInfo, never a pipe path.
    const { port } = relay.server.address() as AddressInfo;

    return `ws://127.0.0.1:${port}${LIVE_SOCKET.PATH}`;
  });

const opened = (url: string, headers: Readonly<Record<string, string>>) =>
  Effect.callback<
    | { readonly refused: number }
    | { readonly authorization: string | null; readonly cookie: string | null }
  >((resume) => {
    let settled = false;

    const settle = (end: { readonly refused: number } | ReturnType<typeof decodeEcho>) => {
      if (settled) return;
      settled = true;
      resume(Effect.succeed(end));
    };

    const socket = new WebSocket(url, { headers: { ...headers } });
    socket.once("unexpected-response", (_request, response) => {
      settle({ refused: response.statusCode ?? 0 });
      socket.terminate();
    });
    socket.once("open", () => {
      const ask: LiveSocketAsk = { id: 1, path: "/api/live/tasks" };
      socket.send(JSON.stringify(ask));
    });
    socket.once("message", (data) => {
      const answer = Schema.decodeUnknownSync(liveSocketAnswerSchema)(JSON.parse(String(data)));
      settle(decodeEcho(JSON.parse(answer.body)));
      socket.terminate();
    });
    socket.on("error", () => undefined);

    return Effect.sync(() => socket.terminate());
  });

const handed = (credential: RelayCredential): string | null =>
  "bearer" in credential ? credential.bearer : credential.page.get("cookie");

it.effect(
  "an upgrade is taken by its bearer whatever origin stands beside it, and by a cookie only from the deployment's own page with no Authorization beside it",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const read: string[] = [];

        const url = yield* standingSocket((credential) =>
          Effect.sync(() => {
            const credentialHanded = handed(credential);
            read.push(credentialHanded ?? "");

            return credentialHanded === IOS_BEARER || credentialHanded === DANA_COOKIE
              ? Option.some(DANA)
              : Option.none();
          }),
        );

        const underBearer = { authorization: IOS_BEARER, cookie: null };

        assert.deepEqual(
          yield* opened(url, { authorization: IOS_BEARER, origin: IOS_ORIGIN }),
          underBearer,
          "the phone's bearer, under the origin its runtime names",
        );
        assert.deepEqual(
          yield* opened(url, { authorization: IOS_BEARER }),
          underBearer,
          "the desktop's bearer, with no origin",
        );
        assert.deepEqual(
          yield* opened(url, {
            origin: "https://evil.test",
            authorization: IOS_BEARER,
            cookie: DANA_COOKIE,
          }),
          underBearer,
          "a bearer is no page's whatever origin and cookie stand beside it, and the cookie is never read",
        );
        assert.deepEqual(
          yield* opened(url, { origin: ORIGIN, cookie: DANA_COOKIE }),
          { authorization: null, cookie: DANA_COOKIE },
          "a page of the deployment's own, by its cookie",
        );
        assert.deepEqual(read, [IOS_BEARER, IOS_BEARER, IOS_BEARER, DANA_COOKIE]);

        assert.deepEqual(
          yield* opened(url, { origin: "https://evil.test", cookie: DANA_COOKIE }),
          { refused: RELAY_UPGRADE_STATUS.FORBIDDEN },
          "another site's page carrying the member's cookie",
        );
        assert.deepEqual(
          yield* opened(url, { origin: IOS_ORIGIN, cookie: DANA_COOKIE }),
          { refused: RELAY_UPGRADE_STATUS.FORBIDDEN },
          "a cookie under the phone's origin is no page's of the deployment's own",
        );
        assert.deepEqual(
          yield* opened(url, {
            origin: "https://evil.test",
            cookie: DANA_COOKIE,
            authorization: "Bearer not-dana",
          }),
          { refused: RELAY_UPGRADE_STATUS.UNAUTHORIZED },
          "a bearer nobody answers for is refused as such, never read past to the cookie",
        );
        assert.deepEqual(
          read.slice(4),
          ["Bearer not-dana"],
          "no cookie of another site's page is read, and only the bearer of the last",
        );
      }),
    ),
);

interface SentMetric {
  readonly name: string;
  readonly value: number;
  readonly attributes: Readonly<Record<string, { readonly value: unknown }>>;
}

interface LogLine {
  readonly level: string;
  readonly message: unknown;
  readonly fields: object;
}

const PRIVATE = "private-words";

const LARGE = "x".repeat(16 * 1024 * 1024);

const observed = Effect.fnUntraced(function* <E>(
  run: (lines: readonly LogLine[]) => Effect.Effect<void, E, Scope.Scope>,
) {
  const sentry = recordingSentry();
  const lines: LogLine[] = [];

  const recorder = Logger.make(({ fiber, logLevel, message }) => {
    lines.push({
      level: logLevel,
      message: Arr.isArray(message) ? message[0] : message,
      fields: fiber.getRef(References.CurrentLogAnnotations),
    });
  });

  yield* Effect.scoped(run(lines)).pipe(
    Effect.provide(Logger.layer([recorder, sentryLogger])),
    Effect.provide(sentry.layer),
  );

  const metrics = sentOfType(sentry.sent, "trace_metric").flatMap(
    ({ text }): SentMetric[] => JSON.parse(text).items,
  );

  const named = (name: string) =>
    metrics.filter((metric) => metric.name === `app.live_socket.${name}`);

  const reported = JSON.stringify([sentry.sent, lines]);
  expect(reported).not.toContain(PRIVATE);
  expect(reported).not.toContain(IOS_BEARER);

  return {
    lines,
    events: sentOfType(sentry.sent, "event").map(({ text }) => JSON.parse(text)),
    values: (name: string) => named(name).map(({ value }) => value),
    tagged: (name: string, attribute: string) =>
      named(name).map(({ attributes }) => attributes[attribute]?.value),
  };
});

const danaOnly: LiveSocketOptions["resolveUserId"] = (credential) =>
  Effect.succeed(handed(credential) === IOS_BEARER ? Option.some(DANA) : Option.none());

const waited = (check: () => void) => Effect.promise(() => vi.waitFor(check, { timeout: 5_000 }));

const dialed = (url: string) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const socket = new WebSocket(url, {
        headers: { authorization: IOS_BEARER },
        perMessageDeflate: false,
      });

      await once(socket, "open");

      return socket;
    }),
    (socket) => Effect.sync(() => socket.terminate()),
  );

const asked = (id: number, query = ""): string =>
  JSON.stringify({ id, path: `/api/live/tasks${query}` } satisfies LiveSocketAsk);

const messages = (lines: readonly LogLine[]) => lines.map(({ message }) => message);

it.effect("each upgrade reports its outcome, and each close its code and how long it stood", () =>
  Effect.gen(function* () {
    const seen = yield* observed((lines) =>
      Effect.gen(function* () {
        const url = yield* standingSocket((credential) =>
          handed(credential) === "Bearer store-down"
            ? Effect.fail(new Cause.UnknownError(new Error(PRIVATE)))
            : danaOnly(credential),
        );

        yield* opened(`${url}?token=${PRIVATE}`, { authorization: `Bearer ${PRIVATE}` });
        yield* opened(url, { origin: "https://evil.test", cookie: DANA_COOKIE });
        yield* opened(`${url}-${PRIVATE}`, { authorization: IOS_BEARER });
        yield* opened(url, { authorization: "Bearer store-down" });

        const first = yield* dialed(url);
        const second = yield* dialed(url);
        yield* TestClock.adjust("90 seconds");
        first.close(4001, PRIVATE);
        yield* waited(() => expect(lines).toHaveLength(1));
        second.terminate();
        yield* waited(() => expect(lines).toHaveLength(2));
      }),
    );

    expect(seen.tagged("upgrades", "outcome")).toEqual([
      "unauthorized",
      "forbidden",
      "not_found",
      "unavailable",
      "accepted",
      "accepted",
    ]);
    expect(seen.values("connections")).toEqual([1, 2, 1, 0]);
    expect(seen.tagged("disconnects", "code")).toEqual(["4001", "1006"]);
    expect(seen.lines).toEqual(
      [4001, 1006].map((code) => ({
        level: "Info",
        message: "a live socket closed",
        fields: { code, durationMs: 90_000 },
      })),
    );
  }),
);

it.effect("a socket still open when the server stands down is reported as it closes", () =>
  Effect.gen(function* () {
    const seen = yield* observed(() =>
      Effect.gen(function* () {
        yield* dialed(yield* standingSocket(danaOnly));
      }),
    );

    expect(seen.values("connections")).toEqual([1, 0]);
    expect(messages(seen.lines)).toEqual(["a live socket closed"]);
  }),
);

it.effect("a socket closed for its policy warns with the reason and never the frame", () =>
  Effect.gen(function* () {
    const seen = yield* observed((lines) =>
      Effect.gen(function* () {
        const url = yield* standingSocket(danaOnly, () => new Promise(() => undefined));

        const garbled = yield* dialed(url);
        garbled.send(PRIVATE);
        yield* waited(() => expect(lines).toHaveLength(2));

        const greedy = yield* dialed(url);

        for (let id = 0; id <= 128; id += 1) greedy.send(asked(id, `?q=${PRIVATE}`));

        yield* waited(() => expect(lines).toHaveLength(4));

        const watchful = yield* dialed(url);

        for (let id = 0; id <= 64; id += 1) {
          const ask: LiveSocketAsk = { id, path: `/api/live/tasks?q=${PRIVATE}`, watch: id };
          watchful.send(JSON.stringify(ask));
        }

        yield* waited(() => expect(lines).toHaveLength(6));
      }),
    );

    const reasons = ["invalid_ask", "too_many_asks", "too_many_watches"];
    expect(seen.tagged("policy_violations", "reason")).toEqual(reasons);
    expect(seen.tagged("disconnects", "code")).toEqual(["1008", "1008", "1008"]);
    expect(seen.lines.filter(({ level }) => level === "Warn")).toEqual(
      reasons.map((reason) => ({
        level: "Warn",
        message: "a live socket broke its policy",
        fields: { code: 1008, reason },
      })),
    );
  }),
);

it.effect("an answer that finds its socket closing counts as a dropped send", () =>
  Effect.gen(function* () {
    const seen = yield* observed((lines) =>
      Effect.gen(function* () {
        const held = Promise.withResolvers<Response>();
        const reached = Promise.withResolvers<void>();
        let wire: Duplex | undefined;

        const url = yield* standingSocket(
          danaOnly,
          (request) => {
            if (!new URL(request.url).searchParams.has("held"))
              return Promise.resolve(new Response(PRIVATE));
            reached.resolve();

            return held.promise;
          },
          (socket) => {
            wire = socket;
          },
        );

        const client = yield* dialed(url);
        client.send(asked(1));
        yield* Effect.promise(() => once(client, "message"));
        client.send(asked(2, "?held"));
        yield* Effect.promise(() => reached.promise);

        client.close(1000);
        client.pause();
        yield* waited(() => expect(wire?.writableFinished).toBe(true));
        held.resolve(new Response(PRIVATE, { status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE }));
        yield* waited(() => expect(messages(lines)).toEqual(["a live socket ask was refused"]));
      }),
    );

    expect(seen.values("send_drops")).toEqual([1]);
  }),
);

it.effect("a socket that stops reading its answers warns once of what is buffered", () =>
  Effect.gen(function* () {
    const seen = yield* observed((lines) =>
      Effect.gen(function* () {
        let wire: Duplex | undefined;

        const url = yield* standingSocket(
          danaOnly,
          (request) =>
            Promise.resolve(
              new Response(new URL(request.url).searchParams.has("large") ? LARGE : PRIVATE),
            ),
          (socket) => {
            wire = socket;
          },
        );

        const client = yield* dialed(url);
        client.pause();
        client.send(asked(1, "?large"));
        yield* waited(() => expect(wire?.writableLength).toBeGreaterThan(1024 * 1024));
        expect(lines).toEqual([]);
        client.send(asked(2));
        client.send(asked(3));
        yield* waited(() => expect(lines).toHaveLength(1));
      }),
    );

    const warnings = seen.lines.filter(({ level }) => level === "Warn");
    expect(messages(warnings)).toEqual(["a live socket is slow to drain"]);
    expect(Object.keys(warnings[0]?.fields ?? {})).toEqual(["bufferedBytes"]);
  }),
);

it.effect(
  "an ask reports its status, and is logged when refused or slower than it may be held",
  () =>
    Effect.gen(function* () {
      const seen = yield* observed(() =>
        Effect.gen(function* () {
          const host = yield* hostSocket;
          const answers = yield* Queue.make<(response: Response) => void>();

          yield* Effect.forkScoped(
            answerLiveSocket(
              host.socket,
              { bearer: IOS_BEARER },
              {
                fetch: () => new Promise((resolve) => Queue.offerUnsafe(answers, resolve)),
                // SAFETY: the handler answers by hand and reads no service of the web runtime's.
                services: Context.empty() as Context.Context<WebServices>,
                origin: ORIGIN,
                flush: Effect.void,
              },
            ),
          );

          const answered = Effect.fnUntraced(function* (
            path: string,
            took: Duration.Input,
            status: number = HOSTED_HTTP_STATUS.OK,
          ) {
            yield* host.ask({ id: 1, path: `${path}q=${PRIVATE}` });
            const answer = yield* Queue.take(answers);
            yield* TestClock.adjust(took);
            answer(new Response(PRIVATE, { status }));
            yield* host.answer;
          });

          yield* answered("/api/live/tasks?", "1 second");
          yield* answered("/api/live/tasks?", "1001 millis");
          yield* answered("/api/live/tasks?sync=5&", LIVE_READ_HOLD);
          yield* answered("/api/live/tasks?sync=5&hold=false&", "2 seconds");
          yield* answered(
            "/api/live/tasks?after=d1&",
            Duration.sum(LIVE_READ_HOLD, Duration.seconds(2)),
          );
          yield* answered("/api/live/tasks?", "5 millis", HOSTED_HTTP_STATUS.UNAUTHORIZED);
          yield* answered(`/api/live/${PRIVATE}?`, 0, HOSTED_HTTP_STATUS.NOT_FOUND);
        }),
      );

      expect(seen.tagged("asks", "status")).toEqual([
        "200",
        "200",
        "200",
        "200",
        "200",
        "401",
        "404",
      ]);

      const slow = (durationMs: number) => ({
        level: "Warn",
        message: "a live socket ask was slow",
        fields: { path: "/api/live/tasks", status: 200, durationMs },
      });

      const refused = (path: string, status: number, durationMs: number) => ({
        level: "Warn",
        message: "a live socket ask was refused",
        fields: { path, status, durationMs },
      });

      expect(seen.lines).toEqual([
        slow(1_001),
        slow(2_000),
        slow(57_000),
        refused("/api/live/tasks", 401, 5),
        refused("other", 404, 0),
      ]);
    }),
);

it.effect(
  "an ask continues the trace it names, a handler that throws is reported on that trace by kind alone, and both are flushed",
  () =>
    Effect.gen(function* () {
      const traceId = "771a43a4192642f0b136d5159a501700";

      const trace = {
        sentryTrace: `${traceId}-b7ad6b7169203331-1`,
        baggage: `sentry-trace_id=${traceId},sentry-sampled=true`,
      };

      const handedOn: (readonly [string | null, string | null, string | null])[] = [];
      let flushes = 0;

      const seen = yield* observed(() =>
        Effect.gen(function* () {
          const url = yield* standingSocket(
            danaOnly,
            ({ headers }) => {
              handedOn.push([
                headers.get("sentry-trace"),
                headers.get("baggage"),
                headers.get("authorization"),
              ]);

              return handedOn.length === 1
                ? Promise.reject(new TypeError(PRIVATE))
                : Promise.resolve(new Response("{}"));
            },
            undefined,
            Effect.sync(() => {
              flushes += 1;
            }),
          );

          const client = yield* dialed(url);
          const ask: LiveSocketAsk = { id: 1, path: `/api/live/tasks?q=${PRIVATE}`, trace };
          client.send(JSON.stringify(ask));
          yield* Effect.promise(() => once(client, "message"));
          yield* waited(() => expect(flushes).toBe(1));

          client.send(asked(2));
          yield* Effect.promise(() => once(client, "message"));
          yield* waited(() => expect(flushes).toBe(2));

          client.close();
          yield* waited(() => expect(flushes).toBe(3));
        }),
      );

      expect(handedOn, "an ask naming no trace is never given another's").toEqual([
        [trace.sentryTrace, trace.baggage, IOS_BEARER],
        [null, null, IOS_BEARER],
      ]);
      expect(seen.events).toHaveLength(1);
      expect(seen.events[0]).toMatchObject({
        contexts: { trace: { trace_id: traceId } },
        tags: { failure: "TypeError", reason: "a live socket ask failed" },
      });
    }),
);
