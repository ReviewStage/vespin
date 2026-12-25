import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { fakeWorkspaceSeams, getTestDB, startTask } from "@repo/database/testing";
import {
  LIVE_SOCKET,
  LIVE_USER_QUERY,
  type LiveSocketAnswer,
  type LiveSocketAsk,
  liveSocketAnswerSchema,
} from "@repo/features/live-wire";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { type Cause, Context, Effect, Logger, Option, Queue, Schema, Stream } from "effect";
import type { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { WebSocket } from "ws";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { RELAY_UPGRADE_STATUS, type RelayCredential } from "../http/relay-upgrade.js";
import type { VoiceFrame, VoiceSocket } from "../http/socket.js";
import type { HostedFetch } from "../orpc/handler.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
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

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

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
    isOpen: Effect.succeed(true),
  };

  return {
    socket,
    ask: (ask: LiveSocketAsk) => Queue.offer(inbound, { text: JSON.stringify(ask) }),
    answer: Effect.map(
      Queue.take(sent),
      (text): LiveSocketAnswer =>
        Schema.decodeUnknownSync(liveSocketAnswerSchema)(JSON.parse(text)),
    ),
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
          const dana = yield* openUser;
          const eli = yield* openUser;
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
});

it.effect("a handler that throws answers 500 and logs its kind and path once", () => {
  const logged: unknown[] = [];

  const recorder = Logger.make(({ message }) => {
    logged.push(message);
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
        ["a live socket ask failed", { path: "/api/live/tasks", kind: "TypeError" }],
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

const standingSocket = (resolveUserId: LiveSocketOptions["resolveUserId"]) =>
  Effect.gen(function* () {
    const relay = liveSocketServer();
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
      fetch: credentialEcho,
      origin: ORIGIN,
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
