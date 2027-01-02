import "@orpc/experimental-effect/extensions/effect";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { oc } from "@orpc/contract";
import { openapi } from "@orpc/openapi";
import { implement } from "@orpc/server";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { getTestDB, openAccounts, openWorkspace, startTask } from "@repo/database/testing";
import { HOSTED_API_VERSION } from "@repo/features/client-identity";
import { HOSTED_ERRORS } from "@repo/features/contract";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { HTTP_METHOD, Viewer, type WireRecord } from "@repo/wire";
import { Cause, Context, Effect, Logger, Option, Schema, Tracer } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { workspaceAs } from "../accounts/workspace-access.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type SessionUserIdResolver,
  type UserIdResolver,
} from "../http/http-effect.js";
import { sentryLogger } from "../observability/sentry.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { recordingSentry, sentOfType } from "../testing/sentry-transport.js";
import { openWorkspacePlugin } from "../testing/workspace-plugin.js";
import {
  accountMiddleware,
  bearerOnlyMiddleware,
  type HostedContext,
  heldReadMiddleware,
  hostedPart,
  sessionMiddleware,
} from "./base.js";

const ORIGIN = "https://app.test";
const ACCOUNT_PATH = "/api/test/account";
const BEARER_PATH = "/api/test/bearer";
const SESSION_PATH = "/api/test/session";
const TASKS_PATH = "/api/test/tasks";
const USER_ID = "user-1";

const callerSchema = Schema.Struct({
  userId: Schema.String,
  carried: Schema.Record(Schema.String, Schema.String),
});

const viewerSchema = Schema.Struct({ userId: Schema.String, viewer: Viewer });

const callerContract = {
  account: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: ACCOUNT_PATH }))
    .output(Schema.flip(viewerSchema)),
  bearer: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: BEARER_PATH }))
    .output(Schema.flip(callerSchema)),
  session: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: SESSION_PATH }))
    .output(Schema.flip(callerSchema)),
  tasks: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: TASKS_PATH }))
    .output(Schema.flip(Schema.Array(Schema.String))),
};

const callers = implement(callerContract).$context<HostedContext>();

const everyone: UserIdResolver = () => Effect.succeed(Option.some(USER_ID));

function routerOver(session: SessionUserIdResolver) {
  return callers.router({
    account: callers.account
      .use(accountMiddleware(session))
      .handler(({ context }) => ({ userId: context.userId, viewer: context.viewer })),
    bearer: callers.bearer
      .use(bearerOnlyMiddleware(everyone))
      .handler(({ context }) => ({ userId: context.userId, carried: {} })),
    session: callers.session.use(sessionMiddleware(session)).handler(({ context }) => ({
      userId: context.userId,
      carried: Object.fromEntries(context.sessionHeaders),
    })),
    tasks: callers.tasks.use(accountMiddleware(session)).effect(function* ({ context }) {
      const rows = yield* Effect.orDie(context.db.selectTasks({ id: task.id }));

      return rows.map(({ id }) => id);
    }),
  });
}

const answer = (session: SessionUserIdResolver, path: string, headers: Record<string, string>) =>
  Effect.gen(function* () {
    const database = Context.make(SqlClient.SqlClient, yield* SqlClient.SqlClient).pipe(
      Context.add(Database, yield* Database),
    );

    // SAFETY: the test procedures read the database alone of the web runtime's services.
    const services = database as Context.Context<WebServices>;

    const response = yield* Effect.promise(() =>
      hostedFetchAsClient(routerOver(session))(
        new Request(`${ORIGIN}${path}`, { headers }),
        services,
      ),
    );

    return { status: response.status, text: yield* Effect.promise(() => response.text()) };
  });

const sessionOf: SessionUserIdResolver = (request) =>
  Effect.succeed(Option.fromNullishOr(request.headers.has("cookie") ? USER_ID : undefined));

const UNAUTHENTICATED = {
  status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
  text: '{"error":"invalid-token"}',
} as const;

const openSessions = Effect.gen(function* () {
  const plugin = yield* openWorkspacePlugin;
  const [ada, grace] = [`user-${randomUUID()}`, `user-${randomUUID()}`];
  yield* Database.use((db) =>
    db
      .insert(user)
      .values([ada, grace].map((id) => ({ id, name: "Test User", email: `${id}@app.test` }))),
  ).pipe(Effect.provide(plugin.database));

  return {
    plugin,
    ada,
    adaCookie: yield* plugin.sessionCookieOf(ada),
    adaBearer: `Bearer ${yield* plugin.sessionBearerOf(ada)}`,
    graceCookie: yield* plugin.sessionCookieOf(grace),
  };
});

it.layer(getTestDB())("the caller middlewares", (it) => {
  it.effect(
    "an account caller is handed on as the Member viewer of its session's user, and refused where the session names nobody",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(yield* answer(sessionOf, ACCOUNT_PATH, { cookie: "session=s1" }), {
          status: HOSTED_HTTP_STATUS.OK,
          text: JSON.stringify({
            userId: USER_ID,
            viewer: Viewer.cases.Member.make({ userId: USER_ID }),
          }),
        });
        assert.deepEqual(yield* answer(sessionOf, ACCOUNT_PATH, {}), UNAUTHENTICATED);
      }),
  );

  it.effect(
    "a bearer-only caller is refused when only a cookie could name it, and read by its bearer",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(
          yield* answer(sessionOf, BEARER_PATH, { cookie: "session=s1" }),
          UNAUTHENTICATED,
        );
        assert.deepEqual(yield* answer(sessionOf, BEARER_PATH, { authorization: "Bearer t" }), {
          status: HOSTED_HTTP_STATUS.OK,
          text: JSON.stringify({ userId: USER_ID, carried: {} }),
        });
      }),
  );

  it.effect(
    "a session caller is answered with the credential that carries its session, and refused where the auth service names nobody or cannot answer",
    () =>
      Effect.gen(function* () {
        assert.deepEqual(
          yield* answer(sessionOf, SESSION_PATH, { cookie: "session=s1", origin: ORIGIN }),
          {
            status: HOSTED_HTTP_STATUS.OK,
            text: JSON.stringify({ userId: USER_ID, carried: { cookie: "session=s1" } }),
          },
        );
        const nobody: SessionUserIdResolver = () => Effect.succeedNone;
        assert.deepEqual(
          yield* answer(nobody, SESSION_PATH, { cookie: "session=s1" }),
          UNAUTHENTICATED,
        );

        const down: SessionUserIdResolver = () =>
          Effect.fail(new Cause.UnknownError("the auth service is down"));

        assert.deepEqual(yield* answer(down, SESSION_PATH, { cookie: "session=s1" }), {
          status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
          text: '{"error":"unavailable"}',
        });
      }),
  );

  it.effect(
    "a request carrying no credential, or only a blank one, is refused as unauthenticated without asking the auth service",
    () =>
      Effect.gen(function* () {
        const anyone: SessionUserIdResolver = () => Effect.succeedSome(USER_ID);

        const down: SessionUserIdResolver = () =>
          Effect.fail(new Cause.UnknownError("the auth service is down"));

        for (const headers of [{}, { cookie: "" }, { cookie: "   " }, { origin: ORIGIN }]) {
          for (const session of [anyone, down]) {
            assert.deepEqual(
              yield* answer(session, SESSION_PATH, headers),
              UNAUTHENTICATED,
              JSON.stringify(headers),
            );
          }
        }
      }),
  );

  it.effect(
    "an Authorization the auth service did not sign is nobody, never the session the cookie beside it names",
    () =>
      Effect.gen(function* () {
        const { plugin, ada, adaCookie } = yield* openSessions;
        const junk = "Bearer not-a-token";

        assert.deepEqual(
          yield* plugin.resolveSessionUserId({
            headers: new Headers({ authorization: junk, cookie: adaCookie }),
          }),
          Option.some(ada),
        );

        for (const authorization of [junk, "Basic YWRhOmxvdmVsYWNl", ""]) {
          assert.deepEqual(
            yield* answer(plugin.resolveSessionUserId, SESSION_PATH, {
              authorization,
              cookie: adaCookie,
            }),
            UNAUTHENTICATED,
            JSON.stringify(authorization),
          );
        }
      }),
  );

  it.effect(
    "the Mac's session bearer and a browser's cookie are each the account they name, carried on to the plugin with nothing beside them",
    () =>
      Effect.gen(function* () {
        const { plugin, ada, adaCookie, adaBearer, graceCookie } = yield* openSessions;

        assert.deepEqual(
          yield* answer(plugin.resolveSessionUserId, SESSION_PATH, {
            cookie: adaCookie,
            origin: ORIGIN,
          }),
          {
            status: HOSTED_HTTP_STATUS.OK,
            text: JSON.stringify({ userId: ada, carried: { cookie: adaCookie } }),
          },
        );
        assert.deepEqual(
          yield* answer(plugin.resolveSessionUserId, SESSION_PATH, {
            authorization: adaBearer,
            cookie: graceCookie,
          }),
          {
            status: HOSTED_HTTP_STATUS.OK,
            text: JSON.stringify({ userId: ada, carried: { authorization: adaBearer } }),
          },
          "the Mac's own session, whatever session a cookie beside it names",
        );
      }),
  );

  it.effect("a handler's db reads its viewer's rows and refuses a foreign tenant's", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const own = yield* startTask(owner, { name: "Own" });
      const foreign = yield* startTask(other, { name: "Foreign" });

      for (const [userId, { id }] of [
        [owner, own],
        [other, foreign],
      ] as const) {
        assert.deepEqual(
          yield* answer(() => Effect.succeedSome(userId), TASKS_PATH, { cookie: "session=s1" }),
          {
            status: HOSTED_HTTP_STATUS.OK,
            text: JSON.stringify([id]),
          },
        );
      }
    }),
  );
});

const MEMBER_WORDS = "fixture-member-words";

const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";

const UNSAMPLED = { traceparent: `00-${TRACE_ID}-b7ad6b7169203331-00` } as const;

const wordsSchema = Schema.Struct({ words: Schema.String });

const wordsContract = (path: `/${string}`, successStatus: number = HOSTED_HTTP_STATUS.OK) =>
  oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.POST, path, successStatus }))
    .input(wordsSchema)
    .output(Schema.flip(wordsSchema));

const watched = implement({
  fast: wordsContract("/fast", HOSTED_HTTP_STATUS.CREATED),
  slow: wordsContract("/slow"),
  held: wordsContract("/held"),
  refused: wordsContract("/refused"),
  broken: wordsContract("/broken"),
}).$context<HostedContext>();

const signedIn = hostedPart.use(accountMiddleware(everyone));

const watchedRouter = {
  ...signedIn.router({
    fast: watched.fast.handler(({ input }) => input),
    slow: watched.slow.effect(function* ({ input }) {
      yield* TestClock.adjust("1500 millis");

      return input;
    }),
    refused: watched.refused.effect(function* () {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
    }),
    broken: watched.broken.effect(function* ({ input }) {
      return yield* Effect.die(new TypeError(input.words));
    }),
  }),
  ...hostedPart.use(heldReadMiddleware).router({
    held: watched.held.effect(function* ({ input }) {
      yield* TestClock.adjust("55 seconds");

      return input;
    }),
  }),
};

interface RequestLine {
  readonly level: string;
  readonly message: string;
  readonly annotations: Readonly<Record<string, string | number>>;
}

interface SentMetric {
  readonly name: string;
  readonly unit?: string;
  readonly value: number;
  readonly attributes: Readonly<Record<string, { readonly value: unknown }>>;
}

const asking = Effect.fnUntraced(function* (
  lines: string[],
  tracer: Tracer.Tracer,
  path: string,
  body: WireRecord,
  headers: Record<string, string> = {},
) {
  const services = Context.add(yield* Effect.context<never>(), Tracer.Tracer, tracer).pipe(
    Context.add(
      Logger.CurrentLoggers,
      new Set([Logger.map(Logger.formatJson, (line) => void lines.push(line)), sentryLogger]),
    ),
  );

  return yield* Effect.promise(async () => {
    const response = await hostedFetchAsClient(watchedRouter)(
      new Request(`${ORIGIN}${path}`, {
        method: HTTP_METHOD.POST,
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
      // SAFETY: the watched procedures yield no service of the web runtime's.
      services as Context.Context<WebServices>,
    );

    return response.status;
  });
});

const unsampledTracer = Tracer.make({ span: (options) => new Tracer.NativeSpan(options) });

const requestLines = (lines: readonly string[]) =>
  lines.map((line) => {
    const { level, message, annotations }: RequestLine = JSON.parse(line);

    return { level, message, annotations };
  });

it.effect(
  "every procedure's exit is measured, and logged when slow, refused, or broken, with no word of its request or answer",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();
      const lines: string[] = [];

      const statuses = yield* Effect.gen(function* () {
        const answered: number[] = [];

        for (const path of ["/fast", "/slow", "/held", "/refused", "/broken"]) {
          answered.push(
            yield* asking(lines, unsampledTracer, path, { words: MEMBER_WORDS }, UNSAMPLED),
          );
        }

        answered.push(
          yield* asking(lines, unsampledTracer, "/fast", { wrong: MEMBER_WORDS }, UNSAMPLED),
        );

        return answered;
      }).pipe(Effect.provide(sentry.layer));

      assert.deepEqual(statuses, [201, 200, 200, 403, 500, 400]);

      const known = {
        traceId: TRACE_ID,
        client: "desktop/0.0.0-test",
        apiVersion: HOSTED_API_VERSION,
      };

      const line = (level: string, annotations: RequestLine["annotations"]) => ({
        level,
        message: "request finished",
        annotations: { ...known, ...annotations },
      });

      assert.deepEqual(requestLines(lines), [
        line("WARN", { procedure: "slow", status: 200, durationMs: 1500, userId: USER_ID }),
        line("WARN", {
          procedure: "refused",
          status: 403,
          durationMs: 0,
          errorCode: "not-permitted",
          userId: USER_ID,
        }),
        line("ERROR", {
          procedure: "broken",
          status: 500,
          durationMs: 0,
          errorCode: "INTERNAL_SERVER_ERROR",
          userId: USER_ID,
        }),
        line("WARN", {
          procedure: "fast",
          status: 400,
          durationMs: 0,
          errorCode: "BAD_REQUEST",
          userId: USER_ID,
        }),
      ]);

      const metrics = sentOfType(sentry.sent, "trace_metric").flatMap(({ text }) => {
        const { items }: { readonly items: readonly SentMetric[] } = JSON.parse(text);

        return items;
      });

      const measured = (name: string) =>
        metrics
          .filter((metric) => metric.name === name)
          .map(({ value, unit, attributes }) => [
            attributes.procedure?.value,
            attributes.status?.value,
            value,
            unit ?? attributes.error_code?.value,
          ]);

      assert.deepEqual(measured("app.orpc.duration_ms"), [
        ["fast", 201, 0, "millisecond"],
        ["slow", 200, 1500, "millisecond"],
        ["held", 200, 55_000, "millisecond"],
        ["refused", 403, 0, "millisecond"],
        ["broken", 500, 0, "millisecond"],
        ["fast", 400, 0, "millisecond"],
      ]);
      assert.deepEqual(measured("app.orpc.responses"), [
        ["fast", 201, 1, undefined],
        ["slow", 200, 1, undefined],
        ["held", 200, 1, undefined],
        ["refused", 403, 1, "not-permitted"],
        ["broken", 500, 1, "INTERNAL_SERVER_ERROR"],
        ["fast", 400, 1, "BAD_REQUEST"],
      ]);

      const left = [
        ...lines,
        ...[...sentOfType(sentry.sent, "log"), ...sentOfType(sentry.sent, "trace_metric")].map(
          ({ text }) => text,
        ),
      ];

      assert.ok(left.every((text) => !text.includes(MEMBER_WORDS)));
    }).pipe(Effect.provide(getTestDB())),
);

it.effect("a fast answer is logged only when its trace is sampled", () =>
  Effect.gen(function* () {
    const lines: string[] = [];
    const words = { words: MEMBER_WORDS };

    yield* asking(lines, unsampledTracer, "/fast", words, UNSAMPLED);
    assert.deepEqual(lines, []);

    yield* asking(lines, unsampledTracer, "/fast", words);
    assert.deepEqual(
      requestLines(lines).map(({ level, annotations }) => [level, annotations.status]),
      [["INFO", 201]],
    );
  }).pipe(Effect.provide(getTestDB())),
);

it.effect("a request its client leaves is counted as closed by the client, never as an error", () =>
  Effect.gen(function* () {
    const sentry = recordingSentry();
    const lines: string[] = [];
    const leaving = new AbortController();

    const left = implement({ left: wordsContract("/left") })
      .$context<HostedContext>()
      .left.effect(function* () {
        leaving.abort();

        return yield* Effect.never;
      });

    yield* Effect.gen(function* () {
      const services = Context.add(
        yield* Effect.context<never>(),
        Tracer.Tracer,
        unsampledTracer,
      ).pipe(
        Context.add(
          Logger.CurrentLoggers,
          new Set([Logger.map(Logger.formatJson, (line) => void lines.push(line))]),
        ),
      );

      yield* Effect.promise(() =>
        hostedFetchAsClient(hostedPart.router({ left }))(
          new Request(`${ORIGIN}/left`, {
            method: HTTP_METHOD.POST,
            headers: { "content-type": "application/json", ...UNSAMPLED },
            body: JSON.stringify({ words: MEMBER_WORDS }),
            signal: leaving.signal,
          }),
          // SAFETY: the left procedure yields no service of the web runtime's.
          services as Context.Context<WebServices>,
        ).catch(() => undefined),
      );
    }).pipe(Effect.provide(sentry.layer));

    assert.deepEqual(lines, []);
    const sent = sentOfType(sentry.sent, "trace_metric").map(({ text }) => text);
    assert.ok(sent.some((text) => text.includes('"app.orpc.responses"') && text.includes("499")));
  }),
);

it.effect(
  "a request's logs and span name its workspace once its caller is let in, and never one it is refused",
  () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const workspaceId = yield* openWorkspace(owner);

      const routes = implement({
        inside: wordsContract("/inside"),
        plain: wordsContract("/plain"),
      }).$context<HostedContext>();

      const asked = Effect.fnUntraced(function* (userId: string, path: string) {
        const lines: string[] = [];
        const spans: Tracer.Span[] = [];

        const tracer = Tracer.make({
          span: (options) => {
            const span = new Tracer.NativeSpan(options);
            spans.push(span);

            return span;
          },
        });

        const database = Context.make(SqlClient.SqlClient, yield* SqlClient.SqlClient).pipe(
          Context.add(Database, yield* Database),
          Context.add(Tracer.Tracer, tracer),
          Context.add(
            Logger.CurrentLoggers,
            new Set([Logger.map(Logger.formatJson, (line) => void lines.push(line))]),
          ),
        );

        const router = hostedPart.router({
          inside: routes.inside
            .use(accountMiddleware(() => Effect.succeedSome(userId)))
            .effect(function* ({ context, input }) {
              yield* workspaceAs(context.db, input.words, WORKSPACE_ROLE.MEMBER);
              yield* Effect.logInfo("let in");

              return input;
            }),
          plain: routes.plain.handler(({ input }) => input),
        });

        const response = yield* Effect.promise(() =>
          hostedFetchAsClient(router)(
            new Request(`${ORIGIN}${path}`, {
              method: HTTP_METHOD.POST,
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ words: workspaceId }),
            }),
            // SAFETY: the procedures read the database alone of the web runtime's services.
            database as Context.Context<WebServices>,
          ),
        );

        return {
          status: response.status,
          logged: requestLines(lines).map(({ message, annotations }) => [
            message,
            annotations.workspaceId,
          ]),
          span: spans.find(({ name }) => name === path.slice(1))?.attributes.get("workspace.id"),
          named: [...lines, ...spans.flatMap(({ attributes }) => [...attributes.values()])].some(
            (text) => String(text).includes(workspaceId),
          ),
        };
      });

      assert.deepEqual(yield* asked(owner, "/inside"), {
        status: HOSTED_HTTP_STATUS.OK,
        logged: [
          ["let in", workspaceId],
          ["request finished", workspaceId],
        ],
        span: workspaceId,
        named: true,
      });

      for (const [userId, path, status] of [
        [other, "/inside", HOSTED_HTTP_STATUS.NOT_FOUND],
        [owner, "/plain", HOSTED_HTTP_STATUS.OK],
      ] as const) {
        assert.deepEqual(yield* asked(userId, path), {
          status,
          logged: [["request finished", undefined]],
          span: undefined,
          named: false,
        });
      }
    }).pipe(Effect.provide(getTestDB())),
);
