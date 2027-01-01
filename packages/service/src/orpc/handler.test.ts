import assert from "node:assert/strict";
import { CLIENT_HEADER, HOSTED_API_VERSION } from "@repo/features/client-identity";
import "@orpc/experimental-effect/extensions/effect";
import { expect, it } from "@effect/vitest";
import {
  type AnyProcedureContract,
  oc,
  ProcedureContract,
  type RouterContract,
} from "@orpc/contract";
import { getOpenAPIMeta, openapi } from "@orpc/openapi";
import { implement } from "@orpc/server";
import { getTestDB, openAccount } from "@repo/database/testing";
import { HOSTED_API_ERROR, IDEMPOTENCY_KEY } from "@repo/features";
import {
  bodyCap,
  declaredProcedure,
  HOSTED_ERRORS,
  hostedContract,
  isNavigable,
  navigable,
} from "@repo/features/contract";
import { HTTP_METHOD } from "@repo/wire";
import { mutation, OPERATION_SCOPE, toProcedure } from "@repo/wire/operation";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import {
  Cause,
  Context,
  Effect,
  ErrorReporter,
  Layer,
  Metric,
  Predicate,
  Redacted,
  Schema,
  SchemaTransformation,
} from "effect";
import { TestClock } from "effect/testing";
import { HostedEnvironment } from "../environment.js";
import {
  productAnalyticsFromEnvironment,
  recordingProductAnalytics,
  SERVER_EVENT,
} from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { type HostedContext, heldReadMiddleware } from "./base.js";
import { type HostedRouter, hostedFetch } from "./handler.js";

const ORIGIN = "https://app.test";
const WHEN_PATH = "/api/test/{id}/when";
const CAPPED_PATH = "/api/test/capped";
const DEFECT_PATH = "/api/test/defect";
const DECLARED_PATH = "/api/test/declared";
const FRAME_PATH = "/api/test/{id}/frame";

const CAP = 64;

const whenSchema = Schema.Struct({
  id: Schema.String.pipe(Schema.decodeTo(Schema.String, SchemaTransformation.toLowerCase())),
  at: Schema.DateFromString,
});

const itemSchema = Schema.Struct({ name: Schema.String });

const AT = new Date(Date.UTC(2026, 9, 18, 12, 30));

const DEFECT = new TypeError("a defect");

const testContract = {
  when: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: WHEN_PATH }))
    .input(Schema.Struct({ id: Schema.String }))
    .output(Schema.flip(whenSchema)),
  capped: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.POST, path: CAPPED_PATH }), bodyCap(CAP))
    .input(itemSchema)
    .output(Schema.flip(itemSchema)),
  defect: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: DEFECT_PATH }))
    .output(Schema.flip(itemSchema)),
  declared: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: DECLARED_PATH }))
    .output(Schema.flip(itemSchema)),
  frame: navigable(
    oc
      .errors(HOSTED_ERRORS)
      .meta(openapi({ method: HTTP_METHOD.GET, path: FRAME_PATH }))
      .input(Schema.Struct({ id: Schema.String }))
      .output(Schema.flip(itemSchema)),
  ),
};

const test = implement(testContract).$context<HostedContext>();

const testRouter = test.router({
  when: test.when.handler(({ input }) => ({ id: input.id.toLowerCase(), at: AT })),
  capped: test.capped.handler(({ input }) => ({ name: input.name })),
  defect: test.defect.use(heldReadMiddleware).effect(function* () {
    return yield* Effect.die(DEFECT);
  }),
  declared: test.declared.use(heldReadMiddleware).effect(function* () {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }),
  frame: test.frame.handler(({ input }) => ({ name: input.id })),
});

function proceduresOf(node: RouterContract, at: readonly string[]) {
  if (node instanceof ProcedureContract) return [{ at: at.join("."), procedure: node }];

  if (!Predicate.isObjectOrArray(node)) return [];

  return Object.entries(node).flatMap(
    ([key, child]): { at: string; procedure: AnyProcedureContract }[] =>
      proceduresOf(child, [...at, key]),
  );
}

const queuedContract = {
  agents: {
    start: oc
      .meta(openapi({ method: HTTP_METHOD.POST, path: "/api/tasks/{id}/agents" }))
      .input(Schema.Struct({ id: Schema.String }))
      .output(Schema.flip(itemSchema)),
  },
};

const queued = implement(queuedContract).$context<HostedContext>();

const queuedRouter = queued.router({
  agents: { start: queued.agents.start.handler(({ input }) => ({ name: input.id })) },
});

it.effect(
  "a build naming an API version below the floor is refused as needing an update but for a write it queues, answered a bare 503 it keeps, and one naming none is answered a path the router does not serve",
  () =>
    Effect.gen(function* () {
      const analytics = recordingProductAnalytics();

      // SAFETY: the test procedures yield no service, so the recorder stands in for the web runtime's.
      const services = (yield* Layer.build(analytics.layer)) as Context.Context<WebServices>;
      const handle = hostedFetch(queuedRouter, () => Effect.succeedSome("user-1"));

      const asked = (
        path: string,
        method: string,
        headers: Record<string, string> = {},
        apiVersion = "26",
      ) =>
        Effect.promise(() =>
          handle(
            new Request(new URL(path, ORIGIN), {
              method,
              headers: {
                [CLIENT_HEADER.CLIENT]: "ios/0.1.0",
                [CLIENT_HEADER.API_VERSION]: apiVersion,
                ...headers,
              },
            }),
            services,
          ),
        );

      const below = yield* asked("/api/tasks/ABC/edits", HTTP_METHOD.GET);

      const keyed = yield* asked("/api/tasks/ABC/edits", HTTP_METHOD.GET, {
        [IDEMPOTENCY_KEY.HEADER]: "write-1",
      });

      const started = yield* asked("/api/tasks/ABC/agents", HTTP_METHOD.POST);

      const later = (apiVersion: string) =>
        Effect.map(
          asked(
            "/api/tasks/ABC/edits",
            HTTP_METHOD.GET,
            { [IDEMPOTENCY_KEY.HEADER]: "write-2" },
            apiVersion,
          ),
          (answer) => answer.status,
        );

      assert.deepEqual(
        [yield* later("27"), yield* later("35"), yield* later("36")],
        [
          HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
          HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
          HOSTED_HTTP_STATUS.NOT_FOUND,
        ],
      );

      assert.deepEqual(
        [
          below.status,
          yield* Effect.promise(() => below.json()),
          keyed.status,
          yield* Effect.promise(() => keyed.text()),
          started.status,
          yield* Effect.promise(() => started.text()),
        ],
        [
          HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
          { error: HOSTED_API_ERROR.HOST_UPGRADE_NEEDED, minimumVersion: "36" },
          HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
          "",
          HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
          "",
        ],
      );

      assert.deepEqual(analytics.recorded, [
        {
          name: SERVER_EVENT.CLIENT_UPGRADE_REQUIRED,
          userId: "user-1",
          properties: { client: "ios", api_version: 26, minimum_api_version: 36 },
          oncePerDay: "ios",
        },
      ]);

      const unnamed = yield* Effect.promise(() =>
        handle(new Request(new URL("/api/tasks/ABC/edits", ORIGIN)), services),
      );

      assert.equal(unnamed.status, HOSTED_HTTP_STATUS.NOT_FOUND);
    }),
);

const postedSchema = Schema.fromJsonString(
  Schema.Struct({
    batch: Schema.Array(
      Schema.Struct({ uuid: Schema.String, event: Schema.String, timestamp: Schema.String }),
    ),
  }),
);

it.effect(
  "server instances refusing one account's outdated build send one event a UTC day for each platform",
  () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const posted: string[] = [];

      const posthog = fakeHttpClientLayer((_url, init) => {
        posted.push(String(init.body));

        return new Response("{}");
      });

      const environment = Layer.succeed(HostedEnvironment, {
        ...noHostedEnvironment,
        posthogProjectApiKey: Redacted.make("phc_project"),
      });

      const analytics = yield* Layer.build(
        productAnalyticsFromEnvironment.pipe(Layer.provide(Layer.mergeAll(environment, posthog))),
      );

      // SAFETY: the queued procedures yield no service, so analytics on the test's clock stands in for the web runtime's.
      const services = Context.merge(
        yield* Effect.context<never>(),
        analytics,
      ) as Context.Context<WebServices>;

      const instances = [1, 2].map(() =>
        hostedFetch(queuedRouter, () => Effect.succeedSome(userId)),
      );

      const refusedBy = (instance: (typeof instances)[number], platform: string) =>
        Effect.promise(() =>
          instance(
            new Request(new URL("/api/tasks/ABC/edits", ORIGIN), {
              headers: {
                [CLIENT_HEADER.CLIENT]: `${platform}/0.1.0`,
                [CLIENT_HEADER.API_VERSION]: "30",
              },
            }),
            services,
          ),
        );

      const day = Effect.gen(function* () {
        for (const instance of instances) {
          for (const platform of ["desktop", "web", "desktop"]) {
            yield* refusedBy(instance, platform);
          }

          yield* TestClock.adjust("1 hour");
        }
      });

      yield* day;
      yield* TestClock.adjust("22 hours");
      yield* day;

      const sent = posted.flatMap((body) => Schema.decodeUnknownSync(postedSchema)(body).batch);

      const kept = new Set(
        sent.map(({ uuid, event, timestamp }) => [uuid, event, timestamp.slice(0, 10)].join(" ")),
      );

      assert.equal(sent.length, 8);
      assert.equal(kept.size, 4);
    }).pipe(Effect.provide(getTestDB())),
);

const renamedOperation = mutation({
  name: "notes.rename",
  scope: OPERATION_SCOPE.TASK,
  since: 36,
  method: HTTP_METHOD.PATCH,
  path: "/api/test/notes",
  input: itemSchema,
  output: itemSchema,
});

const notes = implement({
  rename: toProcedure(renamedOperation, declaredProcedure, HOSTED_ERRORS),
}).$context<HostedContext>();

it.effect(
  "a mutation that claims no receipt is answered alike with a key and without, and counted by which it carried",
  () =>
    Effect.gen(function* () {
      // SAFETY: the test procedures yield no service, so the test's own context stands in for the web runtime's.
      const services = (yield* Effect.context<never>()) as Context.Context<WebServices>;

      const handle = hostedFetchAsClient(
        notes.router({ rename: notes.rename.handler(({ input }) => input) }),
      );

      const renamed = (headers: Record<string, string>) =>
        Effect.promise(async () => {
          const answer = await handle(
            new Request(new URL("/api/test/notes", ORIGIN), {
              method: HTTP_METHOD.PATCH,
              headers: { "content-type": "application/json", ...headers },
              body: JSON.stringify({ name: "Triage" }),
            }),
            services,
          );

          return [answer.status, await answer.json()];
        });

      const key = { [IDEMPOTENCY_KEY.HEADER]: "0199b1f0-0000-7000-8000-000000000001" };
      const answered = [HOSTED_HTTP_STATUS.OK, { name: "Triage" }];
      assert.deepEqual(yield* renamed(key), answered);
      assert.deepEqual(yield* renamed(key), answered);
      assert.deepEqual(yield* renamed({}), answered);

      for (const build of ["1", "2"]) {
        yield* renamed({
          ...key,
          [CLIENT_HEADER.CLIENT]: `ios/${build}`,
          [CLIENT_HEADER.API_VERSION]: `${HOSTED_API_VERSION}${build}`,
        });
      }

      const counted = (yield* Metric.snapshot).flatMap((metric) =>
        metric.id === "app.mutation.answered" && metric.type === "Counter"
          ? [
              [
                `${metric.attributes?.keyed} ${metric.attributes?.api_version}`,
                Number(metric.state.count),
              ],
            ]
          : [],
      );

      assert.deepEqual(Object.fromEntries(counted), {
        [`true ${HOSTED_API_VERSION}`]: 2,
        [`false ${HOSTED_API_VERSION}`]: 1,
        "true other": 2,
      });
    }).pipe(Effect.provideService(Metric.MetricRegistry, new Map())),
);

it.effect(
  "a request naming no client is refused a procedure, and served one a browser navigates to",
  () =>
    Effect.gen(function* () {
      // SAFETY: the test procedures yield no service, so an empty context stands in for the web runtime's.
      const services = Context.empty() as Context.Context<WebServices>;
      const handle = hostedFetch(testRouter, () => Effect.succeedNone);

      const unnamed = (path: string) =>
        Effect.promise(() => handle(new Request(new URL(path, ORIGIN)), services));

      const refused = yield* unnamed("/api/test/abc/when");
      const framed = yield* unnamed("/api/test/abc/frame");

      assert.equal(refused.status, HOSTED_HTTP_STATUS.UPGRADE_REQUIRED);
      assert.deepEqual(
        [framed.status, yield* Effect.promise(() => framed.json())],
        [HOSTED_HTTP_STATUS.OK, { name: "abc" }],
      );
    }),
);

it.effect(
  "a procedure's defect is reported once behind its empty 500, and a refusal its contract declares is not",
  () =>
    Effect.gen(function* () {
      const reported: unknown[] = [];
      const recorder = ErrorReporter.make(({ cause }) => reported.push(Cause.squash(cause)));

      // SAFETY: the test procedures yield no service, so the reporters alone stand in for the web runtime's.
      const services = Context.make(
        ErrorReporter.CurrentErrorReporters,
        new Set([recorder]),
      ) as Context.Context<WebServices>;

      const asked = (path: string) =>
        Effect.promise(async () => {
          const response = await hostedFetchAsClient(testRouter)(
            new Request(new URL(path, ORIGIN)),
            services,
          );

          return { status: response.status, text: await response.text() };
        });

      const refused = yield* asked(DECLARED_PATH);
      expect(refused.status).toBe(HOSTED_HTTP_STATUS.FORBIDDEN);
      expect(reported).toEqual([]);

      expect(yield* asked(DEFECT_PATH)).toEqual({
        status: HOSTED_HTTP_STATUS.INTERNAL_ERROR,
        text: "",
      });
      expect(reported).toEqual([DEFECT]);
    }),
);

it.effect(
  "a request refused before its procedure is counted and logged by status, reason, and route template alone, and one that reaches it is not",
  () =>
    Effect.gen(function* () {
      const statuses: number[] = [];

      const sent = yield* sentTelemetry(
        Effect.gen(function* () {
          // SAFETY: the test procedures yield no service, so the test's own context stands in for the web runtime's.
          const services = (yield* Effect.context<never>()) as Context.Context<WebServices>;

          const ask = (router: HostedRouter, path: string, init: RequestInit = {}, api?: string) =>
            Effect.promise(async () => {
              const headers = new Headers(init.headers);
              headers.set("cookie", "session=cookie-secret");
              headers.set("origin", "https://origin-secret.test");
              headers.set("content-type", "application/json");

              if (api !== undefined) {
                headers.set(CLIENT_HEADER.CLIENT, "ios/0.1.0");
                headers.set(CLIENT_HEADER.API_VERSION, api);
              }

              const request = new Request(new URL(`${path}?token=query-secret`, ORIGIN), {
                ...init,
                headers,
              });

              const answer = await hostedFetch(router, () => Effect.succeedNone)(request, services);
              statuses.push(answer.status);
            });

          const current = String(HOSTED_API_VERSION);
          const post = (body: string) => ({ method: HTTP_METHOD.POST, body });
          const chunks = new Blob(["x".repeat(CAP * 2)]).stream();

          // SAFETY: a streamed request body is sent half-duplex, which the DOM's RequestInit does not name.
          const streamed = {
            method: HTTP_METHOD.POST,
            body: chunks,
            duplex: "half",
          } as RequestInit;

          yield* ask(testRouter, "/api/test/id-secret/when");
          yield* ask(testRouter, "/api/test/id-secret/when", {}, "30");
          yield* ask(testRouter, "/api/path-secret", {}, "30");
          yield* ask(queuedRouter, "/api/tasks/id-secret/agents", post("{}"), "26");
          yield* ask(testRouter, "/api/test/id-secret/when", post("{}"), current);
          yield* ask(testRouter, "/api/path-secret", {}, current);
          yield* ask(
            testRouter,
            CAPPED_PATH,
            { ...post("{}"), headers: { "content-length": String(CAP + 1) } },
            current,
          );
          yield* ask(testRouter, CAPPED_PATH, streamed, current);
          yield* ask(testRouter, CAPPED_PATH, post("{body-secret"), current);
          yield* ask(testRouter, CAPPED_PATH, post('{"name":1}'), current);
          yield* ask(testRouter, CAPPED_PATH, post('{"name":"kept"}'), current);
        }),
      );

      const refusals = [
        { status: 426, reason: "upgrade_required", path: WHEN_PATH },
        { status: 426, reason: "upgrade_required", path: WHEN_PATH },
        { status: 426, reason: "upgrade_required", path: "other" },
        { status: 503, reason: "queued_write", path: "/api/tasks/{id}/agents" },
        { status: 405, reason: "method_not_allowed", path: WHEN_PATH },
        { status: 404, reason: "not_found", path: "other" },
        { status: 413, reason: "body_too_large", path: CAPPED_PATH },
        { status: 413, reason: "body_too_large", path: CAPPED_PATH },
        { status: 400, reason: "undecodable_body", path: CAPPED_PATH },
      ];

      assert.deepEqual(statuses, [...refusals.map(({ status }) => status), 400, 200]);
      assert.deepEqual(
        sent.warnings,
        refusals.map((refusal) => ({ message: "a request was refused early", ...refusal })),
      );
      assert.deepEqual(
        sent.metrics("app.http.early_refusals").map(({ attributes }) => attributes),
        refusals.map(({ status, reason }) => ({ status, reason })),
      );
      assert.doesNotMatch(JSON.stringify(sent), /secret/);
    }),
);

it("every hosted procedure answering a GET with its own status and headers, as a redirect does, is navigable, and no other is", () => {
  const astray = proceduresOf(hostedContract, []).flatMap(({ at, procedure }) => {
    const route = getOpenAPIMeta(procedure);

    const answersNavigation =
      route?.method === HTTP_METHOD.GET && route.outputStructure === "detailed";

    return isNavigable(procedure) === answersNavigation ? [] : [at];
  });

  assert.deepEqual(astray, []);
});
