import assert from "node:assert/strict";
import { CLIENT_HEADER } from "@repo/features/client-identity";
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
import { HOSTED_API_ERROR, IDEMPOTENCY_KEY } from "@repo/features";
import {
  bodyCap,
  HOSTED_ERRORS,
  hostedContract,
  isNavigable,
  navigable,
} from "@repo/features/contract";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { HTTP_METHOD } from "@repo/wire";
import {
  Cause,
  Context,
  Effect,
  ErrorReporter,
  Layer,
  Predicate,
  Schema,
  SchemaTransformation,
} from "effect";
import { recordingProductAnalytics, SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { planLimitReached, repositoryNotReachable } from "../http/http-effect.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { type HostedContext, heldReadMiddleware } from "./base.js";
import { hostedFetch } from "./handler.js";

const ORIGIN = "https://app.test";
const WHEN_PATH = "/api/test/{id}/when";
const REACH_PATH = "/api/test/reach";
const ITEMS_PATH = "/api/test/items";
const DEFECT_PATH = "/api/test/defect";
const CAPPED_PATH = "/api/test/capped";
const LIMITED_PATH = "/api/test/limited";
const DECLARED_PATH = "/api/test/declared";
const UNDECLARED_PATH = "/api/test/undeclared";
const FRAME_PATH = "/api/test/{id}/frame";

const CAP = 64;

const whenSchema = Schema.Struct({
  id: Schema.String.pipe(Schema.decodeTo(Schema.String, SchemaTransformation.toLowerCase())),
  at: Schema.DateFromString,
});

const itemSchema = Schema.Struct({ name: Schema.String });

const AT = new Date(Date.UTC(2026, 9, 18, 12, 30));

const UNREACHED = {
  reason: REPOSITORY_UNREACHED.OTHER_OWNER,
  repository: "acme/app",
  connectedTo: "someone-else",
} as const;

const DEFECT = new TypeError("a defect");

const RESETS_AT = Date.UTC(2026, 9, 21, 15, 40);

const testContract = {
  when: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: WHEN_PATH }))
    .input(Schema.Struct({ id: Schema.String }))
    .output(Schema.flip(whenSchema)),
  reach: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: REACH_PATH }))
    .output(Schema.flip(itemSchema)),
  limited: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: LIMITED_PATH }))
    .output(Schema.flip(itemSchema)),
  create: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.POST, path: ITEMS_PATH }))
    .input(itemSchema)
    .output(Schema.flip(itemSchema)),
  defect: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: DEFECT_PATH }))
    .output(Schema.flip(itemSchema)),
  capped: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.POST, path: CAPPED_PATH }), bodyCap(CAP))
    .input(itemSchema)
    .output(Schema.flip(itemSchema)),
  declared: oc
    .errors({
      [HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE]:
        HOSTED_ERRORS[HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE],
    })
    .meta(openapi({ method: HTTP_METHOD.GET, path: DECLARED_PATH }))
    .output(Schema.flip(itemSchema)),
  undeclared: oc
    .meta(openapi({ method: HTTP_METHOD.GET, path: UNDECLARED_PATH }))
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
  reach: test.reach.effect(function* () {
    return yield* Effect.fail(repositoryNotReachable(UNREACHED));
  }),
  limited: test.limited.effect(function* () {
    return yield* Effect.fail(planLimitReached(RESETS_AT));
  }),
  create: test.create.handler(({ input }) => ({ name: input.name })),
  defect: test.defect.use(heldReadMiddleware).effect(function* () {
    return yield* Effect.die(DEFECT);
  }),
  capped: test.capped.handler(({ input }) => ({ name: input.name })),
  declared: test.declared.use(heldReadMiddleware).effect(function* () {
    return yield* Effect.fail(repositoryNotReachable(UNREACHED));
  }),
  undeclared: test.undeclared.effect(function* () {
    return yield* Effect.fail(repositoryNotReachable(UNREACHED));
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
        },
      ]);

      const unnamed = yield* Effect.promise(() =>
        handle(new Request(new URL("/api/tasks/ABC/edits", ORIGIN)), services),
      );

      assert.equal(unnamed.status, HOSTED_HTTP_STATUS.NOT_FOUND);
    }),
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

it("every hosted procedure answering a GET with its own status and headers, as a redirect does, is navigable, and no other is", () => {
  const astray = proceduresOf(hostedContract, []).flatMap(({ at, procedure }) => {
    const route = getOpenAPIMeta(procedure);

    const answersNavigation =
      route?.method === HTTP_METHOD.GET && route.outputStructure === "detailed";

    return isNavigable(procedure) === answersNavigation ? [] : [at];
  });

  assert.deepEqual(astray, []);
});
