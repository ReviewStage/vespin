import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationLandingPath,
  integrationStatusesAnswerSchema,
} from "@repo/features/integration-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Clock, type Context, Effect, Layer, Option, Schema } from "effect";
import { type HttpClient, HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { vi } from "vitest";
import type { GitHubApp } from "../github/github-app.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { cookieOriginGuard } from "../http/origin-guard.js";
import type { WebServices } from "../runtime.js";
import { fixtureGitHubApp } from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { firstIntegrationAccount, integrationConnectOver } from "../testing/integration-connect.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
  deleteIntegrationAccount,
  deleteIntegrationConnection,
  endIntegrationSignIn,
  fillIntegrationLabel,
  readIntegrationConnections,
  readIntegrationSignIn,
  renameIntegrationConnection,
} from "./integration-store.js";
import {
  type IntegrationsAppSeams,
  integrationsApp,
  mintIntegrationState,
} from "./integrations-app.js";
import { integrationsProcedures } from "./integrations-procedures.js";

/**
 * The integrations an account is offered, as the integrations group answers
 * them: where every provider stands, a sign-in begun, and a sign-in the
 * browser returns from. A provider's allowlist variable names the accounts
 * it is offered to, and every other account is answered as though the
 * deployment never set the provider up. The store is the real one over the
 * migrations on PGlite; the connectors are the production read of the
 * test's variables, asking a Connect that grants everything, or one that
 * holds no grant, as a sign-in declined or never finished leaves it. GitHub has no
 * connector: it stands where the account's own GitHub sign-in does, read
 * through the real GitHub App over the account rows a sign-in leaves.
 */

const ORIGIN = "https://app.test";
const GITHUB = INTEGRATION_PROVIDER.GITHUB;
const SLACK = INTEGRATION_PROVIDER.SLACK;
const SLACK_CONNECTOR = { SLACK_CONNECTOR_UID: "oauth/slack" } as const;
const NOTION = INTEGRATION_PROVIDER.NOTION;
const NOTION_CONNECTOR = { NOTION_CONNECTOR_UID: "oauth/notion" } as const;

/** The deployment the origin guard reads its own origins from. */
const DEPLOYMENT = { VERCEL_ENV: "production", BETTER_AUTH_URL: ORIGIN } as const;
const FOREIGN_ORIGIN = "https://evil.example";

/** The name of the session cookie a browser signed in to an account sends, as the suite's resolver reads it. */
const SESSION_COOKIE = "better-auth.session_token";

function sessionCookieOf(userId: string): string {
  return `${SESSION_COOKIE}=${userId}`;
}

/** A request to the group: the account its bearer names, or the account a browser's session cookie names, and the page it came from. */
interface Sent {
  readonly method?: string;
  readonly userId?: string;
  readonly cookieOf?: string;
  readonly origin?: string;
  readonly body?: string;
  /** The length the request states for its body, where it states one. */
  readonly contentLength?: number;
}

/** One provider's word in a statuses answer. */
function statusIn(body: WireBoundaryInput, provider: IntegrationProvider): string {
  return Schema.decodeUnknownSync(integrationStatusesAnswerSchema)(body).integrations[provider];
}

/** An account whose user row holds this email; its id. */
const openAccount = (email: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email });

    return userId;
  });

/**
 * The group over the test's database and a deployment with these variables
 * and this GitHub App, none unless given, each bearer the account it names,
 * over a Connect that grants everything unless it `declines`, and over the
 * real store unless `seams` stands in for part of it.
 */
const standing = (
  variables: Readonly<Record<string, string>>,
  githubApp: Layer.Layer<GitHubApp, never, HttpClient.HttpClient> = fixtureGitHubApp(undefined),
  network: Layer.Layer<HttpClient.HttpClient> = noNetwork,
  connect: {
    readonly declines?: boolean;
    readonly names?: (subject: string) => string | undefined;
    readonly grantsOnce?: boolean;
  } = {},
  seams: Partial<IntegrationsAppSeams> = {},
) =>
  Effect.gen(function* () {
    const clock = yield* Clock.Clock;
    // Each account added is handed the next of these as its subject at Connect, unique to this group, since the suite's tests share one database.
    const minted = randomUUID();
    let subjects = 0;

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, clock),
      integrationConnectOver(variables, connect),
      Layer.provideMerge(githubApp, network),
    );

    const groupSeams: IntegrationsAppSeams = {
      // The account read as `resolveHostedUserId` reads it: the bearer where one is carried, else the session cookie.
      resolveUserId: (incoming) =>
        Effect.succeed(
          incoming.headers.has("authorization")
            ? Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", ""))
            : Option.fromNullishOr(
                incoming.headers.get("cookie")?.replace(`${SESSION_COOKIE}=`, ""),
              ),
        ),
      readConnections: readIntegrationConnections,
      readSignIn: readIntegrationSignIn,
      beginSignIn: beginIntegrationSignIn,
      completeSignIn: completeIntegrationSignIn,
      endSignIn: endIntegrationSignIn,
      deleteAccount: deleteIntegrationAccount,
      fillLabel: fillIntegrationLabel,
      renameConnection: renameIntegrationConnection,
      mintState: mintIntegrationState,
      mintSubject: () => {
        subjects += 1;

        return `subject-${minted}-${subjects}`;
      },
      // The test's own clock, which also stamps a sign-in begun.
      now: () => clock.currentTimeMillisUnsafe(),
      ...seams,
    };

    // Connect's return to the browser stays on its route group; every other path is a hosted procedure.
    const app = HttpRouter.toWebHandler(
      integrationsApp(groupSeams).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    // SAFETY: the integrations procedures yield the database, Connect, the GitHub App, the clock, and the network alone, which is all a test provides of the web runtime's services.
    const procedureServices = (yield* Effect.context<Layer.Success<typeof services>>().pipe(
      Effect.provide(services),
    )) as Context.Context<WebServices>;

    const procedures = hostedFetchAsClient({ integrations: integrationsProcedures(groupSeams) });

    const answer = (request: Request): Promise<Response> =>
      new URL(request.url).pathname === HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_CONNECTED
        ? app.handler(request)
        : procedures(request, procedureServices);

    yield* Effect.addFinalizer(() => Effect.promise(() => app.dispose()));
    // Every request meets the deployment's origin guard first, as the web routes hand it on.
    const refuseCrossSite = cookieOriginGuard(DEPLOYMENT);

    const fetch = (path: string, init: Sent = {}) =>
      Effect.promise(() => {
        const headers = new Headers();

        if (init.userId !== undefined) headers.set("authorization", `Bearer ${init.userId}`);

        if (init.cookieOf !== undefined) headers.set("cookie", sessionCookieOf(init.cookieOf));

        if (init.origin !== undefined) headers.set("origin", init.origin);

        // Every client of the service names its body JSON, which is how a procedure is told to read it.
        if (init.body !== undefined) headers.set("content-type", "application/json");

        if (init.contentLength !== undefined) {
          headers.set("content-length", String(init.contentLength));
        }

        const request = new Request(new URL(path, ORIGIN), {
          method: init.method ?? "GET",
          headers,
          ...(init.body !== undefined ? { body: init.body } : undefined),
        });

        return Promise.resolve(refuseCrossSite(request) ?? answer(request));
      });

    const ask = (path: string, init: Sent) =>
      Effect.gen(function* () {
        const response = yield* fetch(path, init);
        // SAFETY: the group answers JSON; the test compares it as the wire value it is.
        const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;

        return { status: response.status, body };
      });

    return {
      /** Any of the group's paths, answered as status and body. */
      ask,
      /** Any of the group's paths, answered as its status, the two headers a caller reads, and its bytes. */
      bytes: (path: string, init: Sent) =>
        Effect.gen(function* () {
          const response = yield* fetch(path, init);

          return {
            status: response.status,
            contentType: response.headers.get("content-type"),
            cacheControl: response.headers.get("cache-control"),
            text: yield* Effect.promise(() => response.text()),
          };
        }),
      /** Where Slack stands for the account. */
      slackStatus: (userId: string) =>
        Effect.map(
          ask(HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS, { userId }),
          // SAFETY: a statuses answer is a record of every provider's word.
          ({ body }) => (body as { integrations: Record<string, string> }).integrations[SLACK],
        ),
      /** Where GitHub stands for the account. */
      githubStatus: (userId: string) =>
        Effect.map(
          ask(HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS, { userId }),
          // SAFETY: a statuses answer is a record of every provider's word.
          ({ body }) => (body as { integrations: Record<string, string> }).integrations[GITHUB],
        ),
      disconnectGithub: (userId: string) =>
        ask(`/api/account/integrations/${GITHUB}/disconnect`, { method: "POST", userId }),
      /** The names of the tools GitHub's server offers the account. */
      githubTools: (userId: string) =>
        Effect.map(
          ask(`/api/account/integrations/${GITHUB}/tools`, { userId }),
          // SAFETY: a tools answer is a list of named tools.
          ({ body }) => (body as { tools: { name: string }[] }).tools.map((tool) => tool.name),
        ),
      /** A Cancel of the account's Slack sign-in, answering where Slack then stands. */
      cancelSlack: (userId: string) =>
        Effect.map(
          ask(`/api/account/integrations/${SLACK}/cancel`, { method: "POST", userId }),
          // SAFETY: a cancel answers the one provider's word.
          ({ body }) => (body as { status: string }).status,
        ),
      connectSlack: (userId: string) =>
        ask(`/api/account/integrations/${SLACK}/connect`, { method: "POST", userId }),
      /** Where the browser returning from a Slack sign-in under way for the account lands. */
      slackLanding: (userId: string) =>
        Effect.gen(function* () {
          const state = mintIntegrationState();
          yield* beginIntegrationSignIn(userId, firstIntegrationAccount(userId, SLACK), state);

          const response = yield* fetch(
            `${HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_CONNECTED}?state=${state}`,
          );

          return response.headers.get("location");
        }),
    };
  });

/** The origin guard says at warn what it refused; the suite keeps those lines off its own output. */
const quietGuard = Effect.acquireRelease(
  Effect.sync(() => vi.spyOn(console, "warn").mockImplementation(() => undefined)),
  () => Effect.sync(() => vi.restoreAllMocks()),
);

const UNAVAILABLE_REFUSAL = {
  status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
  body: { error: HOSTED_API_ERROR.UNAVAILABLE },
};

it.layer(getTestDB())("the integrations an account is offered", (it) => {
  it.effect(
    "a domain entry offers the integration to every email at that domain, whatever its case, and to no other account, which can neither begin nor finish a sign-in",
    () =>
      Effect.gen(function* () {
        const group = yield* standing({
          ...SLACK_CONNECTOR,
          SLACK_ALLOWED_ACCOUNTS: " @StageReview.example ",
        });

        const member = yield* openAccount("Dean@stagereview.EXAMPLE");
        const lookalike = yield* openAccount("dean@notstagereview.example");
        const outsider = yield* openAccount("sam@elsewhere.example");

        assert.equal(yield* group.slackStatus(member), INTEGRATION_STATUS.DISCONNECTED);
        assert.equal((yield* group.connectSlack(member)).status, HOSTED_HTTP_STATUS.OK);
        assert.equal(
          yield* group.slackLanding(member),
          integrationLandingPath(SLACK, INTEGRATION_LANDING_STATUS.CONNECTED),
        );

        for (const withheld of [lookalike, outsider]) {
          assert.equal(yield* group.slackStatus(withheld), INTEGRATION_STATUS.UNAVAILABLE);
          assert.deepEqual(yield* group.connectSlack(withheld), UNAVAILABLE_REFUSAL);
        }

        assert.equal(
          yield* group.slackLanding(outsider),
          integrationLandingPath(SLACK, INTEGRATION_LANDING_STATUS.UNAVAILABLE),
        );
        assert.equal(yield* group.slackStatus(outsider), INTEGRATION_STATUS.UNAVAILABLE);
      }),
  );

  it.effect(
    "a settle a session cookie carries from the deployment's own page settles every sign-in under way, and one from a foreign page is refused before it settles anything",
    () =>
      Effect.gen(function* () {
        yield* quietGuard;
        const group = yield* standing(SLACK_CONNECTOR);
        const account = yield* openAccount("kim@cookie-settle.example");
        assert.equal((yield* group.connectSlack(account)).status, HOSTED_HTTP_STATUS.OK);

        const settle = (origin: string) =>
          group.ask(HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_SETTLE, {
            method: "POST",
            cookieOf: account,
            origin,
          });

        const browsedSlack = Effect.map(
          group.ask(HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS, { cookieOf: account }),
          ({ body }) => statusIn(body, SLACK),
        );

        assert.deepEqual(yield* settle(FOREIGN_ORIGIN), {
          status: HOSTED_HTTP_STATUS.FORBIDDEN,
          body: { error: HOSTED_API_ERROR.NOT_PERMITTED },
        });
        assert.equal(yield* browsedSlack, INTEGRATION_STATUS.PENDING);

        const settled = yield* settle(ORIGIN);
        assert.equal(settled.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(statusIn(settled.body, SLACK), INTEGRATION_STATUS.CONNECTED);
        assert.equal(yield* browsedSlack, INTEGRATION_STATUS.CONNECTED);
      }),
  );

  it.effect(
    "an allowlist set to blanks, or to entries of neither shape, offers the integration to no account rather than every one",
    () =>
      Effect.gen(function* () {
        const anyone = yield* openAccount("quinn@elsewhere.example");

        for (const listed of ["   ", "@", " @ , app.example, @@elsewhere.example, quinn@"]) {
          const group = yield* standing({ ...SLACK_CONNECTOR, SLACK_ALLOWED_ACCOUNTS: listed });
          assert.equal(yield* group.slackStatus(anyone), INTEGRATION_STATUS.UNAVAILABLE, listed);
        }
      }),
  );

  it.effect(
    "a disconnect that read an account replaced since under the same name, even the first under the same subject, leaves the replacement standing and says so",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount("dee@replaced.example");

        const first = (state: string) =>
          Effect.andThen(
            beginIntegrationSignIn(userId, firstIntegrationAccount(userId, NOTION), state),
            completeIntegrationSignIn(userId, NOTION, state),
          );

        yield* first(`state-read-${userId}`);
        const read = yield* readIntegrationConnections(userId);
        // Another window disconnects it and connects Notion again, under the same name and subject, after this disconnect read it.
        yield* deleteIntegrationConnection(userId, NOTION);
        yield* first(`state-replacing-${userId}`);
        const replacing = yield* readIntegrationConnections(userId);
        let reads = 0;

        const group = yield* standing(NOTION_CONNECTOR, undefined, undefined, undefined, {
          readConnections: () => {
            reads += 1;

            return Effect.succeed(reads === 1 ? read : replacing);
          },
        });

        const answer = yield* group.ask(`/api/account/integrations/${NOTION}/disconnect`, {
          method: "POST",
          userId,
        });

        assert.deepEqual(answer.body, { status: INTEGRATION_STATUS.CONNECTED });
        assert.deepEqual(
          (yield* readIntegrationConnections(userId)).map((row) => row.id),
          replacing.map((row) => row.id),
        );
      }),
  );
  it.effect(
    "a procedure's refusals are byte for byte the old group's: each bare, under no cache header, and the caller read before the provider or the body",
    () =>
      Effect.gen(function* () {
        const group = yield* standing(SLACK_CONNECTOR);
        const userId = yield* openAccount("bea@bytes.example");

        const refusal = (status: number, error: string) => ({
          status,
          contentType: "application/json",
          cacheControl: null,
          text: JSON.stringify({ error }),
        });

        assert.deepEqual(
          yield* group.bytes(`/api/account/integrations/${SLACK}/connect`, { method: "POST" }),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
        // An unsigned caller with a body its schema refuses is still told it is unsigned.
        assert.deepEqual(
          yield* group.bytes(`/api/account/integrations/${SLACK}/rename?connection=slack`, {
            method: "POST",
            body: JSON.stringify({ label: 7, extra: true }),
          }),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
        assert.deepEqual(
          yield* group.bytes("/api/account/integrations/nowhere/tools", { userId }),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* group.bytes(`/api/account/integrations/${SLACK}/connect`, { userId }),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
        assert.deepEqual(
          yield* group.bytes(`/api/account/integrations/${NOTION}/cancel`, {
            method: "POST",
            userId,
          }),
          refusal(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE),
        );
      }),
  );
});
