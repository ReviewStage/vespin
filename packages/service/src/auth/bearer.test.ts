import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { session, user } from "@repo/database/schemas/auth";
import { openWorkspace } from "@repo/database/testing";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import {
  TASK_SECTION_WRITE,
  type TaskSectionWrite,
  taskSectionsWrittenSchema,
} from "@repo/features/task-section-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { APIError } from "better-auth/api";
import { makeSignature } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { type Context, Effect, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, expect, vi } from "vitest";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { UserIdResolver } from "../http/http-effect.js";
import type { WebServices } from "../runtime.js";
import { taskSectionsProcedures } from "../tasks/task-sections-procedures.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { openWorkspacePlugin } from "../testing/workspace-plugin.js";
import { auth } from "./auth.js";
import { SESSION_COOKIE_CACHE, tokenClientClaim } from "./auth-policy.js";
import {
  hostedUserId,
  relayUserId,
  requestUserId,
  resolveHostedBearerUserId,
  resolveHostedUserId,
} from "./bearer.js";
import { BEARER_CALLER_TTL, bearerCallersLayer, type UserInfoEndpoint } from "./bearer-callers.js";
import { browserSessionUserId } from "./browser-session.js";
import { CallerConnection } from "./caller-connection.js";

const ORIGIN = "https://app.test";

const ADA_BEARER = "Bearer oauth-token-of-ada";

const FOREIGN_SECRET = "another-deployment-secret-with-enough-length";

const GRACE_BEARER = "Bearer oauth-token-of-grace";

const SESSION_TOKEN = "session-token-fixture";

const noSession = {
  getSession: () => Promise.resolve({ headers: new Headers(), response: null }),
};

const refusedToken = () => new APIError("UNAUTHORIZED", { error: "invalid_token" });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function request(headers: Record<string, string> = {}): Request {
  return new Request("https://app.test/api/voice/mint", { method: "POST", headers });
}

function fakeAuthService(tokens: Map<string, string>, revokeAsAnswered = false) {
  vi.spyOn(auth.api, "oauth2UserInfo").mockImplementation(
    // SAFETY: `hostedUserInfo` reads `sub` alone, which the fake answers as the endpoint does.
    (async (context: { headers: Headers }) => {
      const authorization = context.headers.get("authorization") ?? "";
      const sub = tokens.get(authorization);

      if (sub === undefined) throw refusedToken();

      if (revokeAsAnswered) tokens.delete(authorization);

      return { sub };
    }) as typeof auth.api.oauth2UserInfo,
  );
}

const bearerUserId = (authorization: string) =>
  resolveHostedBearerUserId(request({ authorization }));

function read(headers: Record<string, string>): Request {
  return new Request(new URL(HOSTED_SERVICE_PATH.TASK_SECTIONS, ORIGIN), { headers });
}

const signedElsewhere = (cookie: string) =>
  Effect.promise(async () => {
    const at = cookie.indexOf("=");
    const signed = decodeURIComponent(cookie.slice(at + 1));
    const token = signed.slice(0, signed.lastIndexOf("."));
    const forged = `${token}.${await makeSignature(token, FOREIGN_SECRET)}`;

    return `${cookie.slice(0, at)}=${encodeURIComponent(forged)}`;
  });

const openAccounts = Effect.gen(function* () {
  const plugin = yield* openWorkspacePlugin;
  const [ada, grace] = [`user-${randomUUID()}`, `user-${randomUUID()}`];
  yield* Database.use((db) =>
    db
      .insert(user)
      .values([ada, grace].map((id) => ({ id, name: "Test User", email: `${id}@app.test` }))),
  ).pipe(Effect.provide(plugin.database));

  const userInfo: UserInfoEndpoint = (input) =>
    Effect.succeed(input.headers.get("authorization") === ADA_BEARER ? { sub: ada } : undefined);

  const resolveUserId: UserIdResolver = (incoming) =>
    requestUserId(incoming, userInfo, plugin.resolveSessionUserId);

  return {
    plugin,
    ada,
    grace,
    userInfo,
    resolveUserId,
    adaCookie: yield* plugin.sessionCookieOf(ada),
    graceCookie: yield* plugin.sessionCookieOf(grace),
  };
});

const answerTo = (resolveUserId: UserIdResolver, request: Request) =>
  Effect.gen(function* () {
    // SAFETY: the sections procedures yield the database and the clock alone, which the test's own context holds.
    const services = (yield* Effect.context<never>()) as Context.Context<WebServices>;

    const handle = hostedFetchAsClient({
      taskSections: taskSectionsProcedures({ resolveUserId }),
    });

    return yield* Effect.promise(() => handle(request, services));
  });

const sectionsBy = (resolveUserId: UserIdResolver, request: Request) =>
  Effect.gen(function* () {
    const response = yield* answerTo(resolveUserId, request);
    // SAFETY: the route answers JSON; the test reads it as the wire value it is.
    const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;
    assert.equal(response.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(body));
    const answered = readEither(taskSectionsWrittenSchema)(unparsedWire(body));

    if (Result.isFailure(answered))
      return assert.fail(`not the wire's: ${answered.failure.refusal}`);

    return answered.success.sections.map((section) => section.title);
  });

it.effect("a request without a bearer header resolves nobody", () =>
  Effect.gen(function* () {
    const userId = yield* hostedUserId(request(), () => Effect.succeed({ sub: "user-1" }));
    assert.deepEqual(userId, Option.none());
  }),
);

it.effect("a rejected, malformed, or subjectless answer is one indistinguishable no", () =>
  Effect.gen(function* () {
    const rejected = yield* hostedUserId(request({ authorization: "Bearer expired" }), () =>
      Effect.tryPromise(() => Promise.reject(refusedToken())),
    );

    assert.deepEqual(rejected, Option.none());

    const malformed = yield* hostedUserId(request({ authorization: "Bearer odd" }), () =>
      Effect.succeed(undefined),
    );

    assert.deepEqual(malformed, Option.none());

    const subjectless = yield* hostedUserId(request({ authorization: "Bearer odd" }), () =>
      Effect.succeed({ sub: "" }),
    );

    assert.deepEqual(subjectless, Option.none());
  }),
);

it.effect.each([
  {
    reason: "invalid_token",
    read: hostedUserId(request({ authorization: ADA_BEARER }), () =>
      Effect.tryPromise(() => Promise.reject(refusedToken())),
    ),
  },
  {
    reason: "unavailable",
    read: hostedUserId(request({ authorization: ADA_BEARER }), () =>
      Effect.tryPromise(() => Promise.reject(new Error(`no answer for ${ADA_BEARER}`))),
    ),
  },
  {
    reason: "invalid_session",
    read: browserSessionUserId(noSession)({
      headers: new Headers({ cookie: `better-auth.session_token=${SESSION_TOKEN}` }),
    }),
  },
])("a caller refused as $reason is counted by that reason alone", ({ reason, read }) =>
  Effect.gen(function* () {
    const seen = yield* sentTelemetry(
      read.pipe(
        Effect.ignore,
        Effect.annotateLogs({ userId: "user-private", sessionId: SESSION_TOKEN }),
      ),
    );

    assert.deepEqual(seen.metrics("app.auth.failures"), [{ value: 1, attributes: { reason } }]);
    assert.deepEqual(seen.warnings, [{ message: "authentication failed", reason }]);

    for (const held of ["oauth-token-of-ada", SESSION_TOKEN, "user-private"]) {
      assert.ok(!seen.text.includes(held), `${held} is not sent`);
    }
  }),
);

it.effect("a visitor who presents no credential is no failed sign-in", () =>
  Effect.gen(function* () {
    const seen = yield* sentTelemetry(
      Effect.ignore(
        Effect.andThen(
          hostedUserId(request(), () => Effect.succeed(undefined)),
          browserSessionUserId(noSession)({ headers: new Headers({ cookie: "theme=dark" }) }),
        ),
      ),
    );

    assert.deepEqual(seen.metrics("app.auth.failures"), []);
    assert.deepEqual(seen.warnings, []);
  }),
);

it.effect("a request with no Authorization is the account its browser session cookie names", () =>
  Effect.gen(function* () {
    const { ada, grace, adaCookie, graceCookie, resolveUserId } = yield* openAccounts;

    assert.deepEqual(yield* resolveUserId(read({ cookie: adaCookie })), Option.some(ada));
    assert.deepEqual(yield* resolveUserId(read({ cookie: graceCookie })), Option.some(grace));
    assert.deepEqual(
      yield* resolveUserId(read({ cookie: yield* signedElsewhere(adaCookie) })),
      Option.none(),
      "Ada's own session, signed under a secret the deployment never held",
    );
  }),
);

it.effect(
  "a relay's upgrade names the account the desktop's bearer names, or the one a page's cookie names",
  () =>
    Effect.gen(function* () {
      const { ada, grace, graceCookie, userInfo, plugin } = yield* openAccounts;

      const named = (credential: Parameters<typeof relayUserId>[0]) =>
        relayUserId(credential, userInfo, plugin.resolveSessionUserId);

      assert.deepEqual(yield* named({ bearer: ADA_BEARER }), Option.some(ada));
      assert.deepEqual(yield* named({ bearer: GRACE_BEARER }), Option.none());
      assert.deepEqual(
        yield* named({ page: new Headers({ cookie: graceCookie }) }),
        Option.some(grace),
      );
      assert.deepEqual(
        yield* named({ page: new Headers({ cookie: yield* signedElsewhere(graceCookie) }) }),
        Option.none(),
        "Grace's own session, signed under a secret the deployment never held",
      );
    }),
);

it.effect(
  "an OAuth bearer is the account it names, whatever session a cookie beside it names",
  () =>
    Effect.gen(function* () {
      const { ada, graceCookie, resolveUserId } = yield* openAccounts;

      assert.deepEqual(yield* resolveUserId(read({ authorization: ADA_BEARER })), Option.some(ada));
      assert.deepEqual(
        yield* resolveUserId(read({ authorization: ADA_BEARER, cookie: graceCookie })),
        Option.some(ada),
      );
    }),
);

it.effect(
  "an Authorization that does not verify is nobody, never the session the cookie beside it names",
  () =>
    Effect.gen(function* () {
      const { plugin, grace, graceCookie, resolveUserId } = yield* openAccounts;
      const junk = "Bearer not-a-token";

      assert.deepEqual(
        yield* plugin.resolveSessionUserId({
          headers: new Headers({ authorization: junk, cookie: graceCookie }),
        }),
        Option.some(grace),
      );

      for (const authorization of [junk, "Basic Z3JhY2U6aG9wcGVy", ""]) {
        assert.deepEqual(
          yield* resolveUserId(read({ authorization, cookie: graceCookie })),
          Option.none(),
          JSON.stringify(authorization),
        );
      }
    }),
);

it.effect(
  "the bearer resolutions the Mac's commands take, and the one beneath them, never read the session a cookie names",
  () =>
    Effect.gen(function* () {
      const { plugin, ada, adaCookie, userInfo } = yield* openAccounts;
      vi.spyOn(auth.api, "getSession").mockImplementation(
        // SAFETY: the resolvers read the session's user id alone, with the headers they ask for, which both instances answer from the same row.
        async (context) =>
          (await plugin.api.getSession({
            headers: context?.headers ?? new Headers(),
            returnHeaders: true,
          })) as never,
      );
      const cookieOnly = read({ cookie: adaCookie });

      assert.deepEqual(
        yield* resolveHostedUserId(cookieOnly),
        Option.some(ada),
        "the account routes' resolution takes the cookie",
      );
      assert.deepEqual(yield* resolveHostedBearerUserId(cookieOnly), Option.none());
      assert.deepEqual(yield* hostedUserId(cookieOnly, userInfo), Option.none());
    }),
);

it.effect(
  "one account's session cookie reads none of another's rows on an account route, and changes only its own",
  () =>
    Effect.gen(function* () {
      const { plugin, ada, adaCookie, graceCookie, resolveUserId } = yield* openAccounts;
      const workspaceId = yield* openWorkspace(ada).pipe(Effect.provide(plugin.database));
      const id = randomUUID();

      const sections = (cookie: string, change?: TaskSectionWrite) =>
        sectionsBy(
          resolveUserId,
          new Request(new URL(HOSTED_SERVICE_PATH.TASK_SECTIONS, ORIGIN), {
            method: change === undefined ? "GET" : "PUT",
            headers: { cookie, "content-type": "application/json" },
            ...(change === undefined ? undefined : { body: JSON.stringify(change) }),
          }),
        ).pipe(Effect.provide(plugin.database));

      const launch = { kind: TASK_SECTION_WRITE.CREATE, id, workspaceId, title: "Launch" } as const;

      assert.deepEqual(yield* sections(adaCookie, launch), ["Launch"]);
      assert.deepEqual(yield* sections(graceCookie), [], "another account's cookie reads none");
      assert.deepEqual(yield* sections(graceCookie, { kind: TASK_SECTION_WRITE.DELETE, id }), []);
      assert.deepEqual(yield* sections(adaCookie), ["Launch"], "and deletes none of them");
    }),
);

it.effect(
  "a bearer resolved within the TTL is answered by the instance, and asked afresh after it",
  () =>
    Effect.gen(function* () {
      const tokens = new Map([[ADA_BEARER, "user-ada"]]);
      fakeAuthService(tokens, true);

      assert.deepEqual(yield* bearerUserId(ADA_BEARER), Option.some("user-ada"));
      assert.deepEqual(yield* bearerUserId(ADA_BEARER), Option.some("user-ada"));
      yield* TestClock.adjust(BEARER_CALLER_TTL);
      assert.deepEqual(yield* bearerUserId(ADA_BEARER), Option.none());
    }).pipe(Effect.provide(bearerCallersLayer)),
);

it.effect("two bearers never answer for each other on one instance", () =>
  Effect.gen(function* () {
    const tokens = new Map([
      [ADA_BEARER, "user-ada"],
      [GRACE_BEARER, "user-grace"],
    ]);

    fakeAuthService(tokens, true);

    for (const _round of [1, 2]) {
      assert.deepEqual(yield* bearerUserId(ADA_BEARER), Option.some("user-ada"));
      assert.deepEqual(yield* bearerUserId(GRACE_BEARER), Option.some("user-grace"));
      assert.deepEqual(yield* bearerUserId("Bearer oauth-token-of-nobody"), Option.none());
    }
  }).pipe(Effect.provide(bearerCallersLayer)),
);

it.effect(
  "a browser's session reads from its cookie cache for at most the cache's age after it is revoked",
  () =>
    Effect.gen(function* () {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 9, 20) });
      const { plugin, ada, adaCookie, resolveUserId } = yield* openAccounts;

      const minted = yield* Effect.promise(() =>
        plugin.api.getSession({ headers: new Headers({ cookie: adaCookie }), returnHeaders: true }),
      );

      const cached = minted.headers
        .getSetCookie()
        .map((cookie) => cookie.slice(0, cookie.indexOf(";")))
        .find((cookie) => cookie.includes("session_data="));

      assert.ok(cached, "a session read hands the browser its cache cookie");
      yield* Database.use((db) => db.delete(session).where(eq(session.userId, ada))).pipe(
        Effect.provide(plugin.database),
      );
      const withCache = read({ cookie: `${adaCookie}; ${cached}` });

      assert.deepEqual(yield* resolveUserId(read({ cookie: adaCookie })), Option.none());
      assert.deepEqual(yield* resolveUserId(withCache), Option.some(ada));
      vi.advanceTimersByTime(SESSION_COOKIE_CACHE.cookieCache.maxAge * 1000 + 1);
      assert.deepEqual(yield* resolveUserId(withCache), Option.none());
    }),
);

it.effect(
  "a bearer holds its token's outside client as the caller's connection, cached or not, and an app's own client holds none",
  () =>
    Effect.gen(function* () {
      const clients = new Map<string, string>([
        [ADA_BEARER, FIRST_PARTY_OAUTH_CLIENT_ID.CLI],
        [GRACE_BEARER, FIRST_PARTY_OAUTH_CLIENT_ID.DESKTOP],
      ]);

      vi.spyOn(auth.api, "oauth2UserInfo").mockImplementation(
        // SAFETY: `hostedUserInfo` reads `sub` and the client claim alone, which the fake answers as the endpoint does.
        (async (context: { headers: Headers }) => {
          const authorization = context.headers.get("authorization") ?? "";

          return {
            sub: `user-of-${authorization}`,
            ...tokenClientClaim({ jwt: { client_id: clients.get(authorization) } }),
          };
        }) as typeof auth.api.oauth2UserInfo,
      );

      const heldFor = (authorization: string) =>
        Effect.gen(function* () {
          const held: CallerConnection["Service"] = { connection: Option.none() };
          yield* bearerUserId(authorization).pipe(Effect.provideService(CallerConnection, held));

          return held.connection;
        });

      expect([
        yield* heldFor(ADA_BEARER),
        yield* heldFor(ADA_BEARER),
        yield* heldFor(GRACE_BEARER),
      ]).toEqual([
        Option.some({ userId: `user-of-${ADA_BEARER}`, clientId: FIRST_PARTY_OAUTH_CLIENT_ID.CLI }),
        Option.some({ userId: `user-of-${ADA_BEARER}`, clientId: FIRST_PARTY_OAUTH_CLIENT_ID.CLI }),
        Option.none(),
      ]);
    }).pipe(Effect.provide(bearerCallersLayer)),
);
