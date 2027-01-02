import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationLandingPath,
  integrationStatusesAnswerSchema,
} from "@repo/features/integration-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { INTEGRATIONS_PATH } from "@repo/wire/integrations";
import { noNetwork } from "@repo/wire/testing";
import { Clock, type Context, Effect, Layer, Option, Schema } from "effect";
import { type HttpClient, HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { vi } from "vitest";
import type { GitHubApp } from "../github/github-app.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { cookieOriginGuard } from "../http/origin-guard.js";
import type { WebServices } from "../runtime.js";
import {
  fakeGitHub,
  fixtureGitHubApp,
  GITHUB_FIXTURE_MEMBER,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { integrationConnectOver } from "../testing/integration-connect.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
  deleteIntegrationAccount,
  endIntegrationSignIn,
  fillIntegrationLabel,
  readIntegrationConnections,
  readIntegrationSignIn,
  renameIntegrationConnection,
} from "./integration-store.js";
import {
  type IntegrationsRouteSeams,
  integrationsApp,
  mintIntegrationState,
} from "./integrations-app.js";
import { integrationsProcedures } from "./integrations-procedures.js";

const ORIGIN = "https://app.test";
const SLACK = INTEGRATION_PROVIDER.SLACK;
const NOTION = INTEGRATION_PROVIDER.NOTION;

const DEPLOYMENT = { VERCEL_ENV: "production", BETTER_AUTH_URL: ORIGIN } as const;
const FOREIGN_ORIGIN = "https://evil.example";

const SESSION_COOKIE = "better-auth.session_token";

function sessionCookieOf(userId: string): string {
  return `${SESSION_COOKIE}=${userId}`;
}

interface Sent {
  readonly method?: string;
  readonly userId?: string;
  readonly cookieOf?: string;
  readonly origin?: string;
  readonly body?: string;
}

function statusIn(body: WireBoundaryInput, provider: IntegrationProvider): string {
  return Schema.decodeUnknownSync(integrationStatusesAnswerSchema)(body).integrations[provider];
}

const openAccount = (email: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: userId, name: "Test User", email });
    yield* openWorkspace(userId);

    return userId;
  });

const standing = (
  variables: Readonly<Record<string, string>>,
  connect: { readonly unreachable?: boolean } = {},
  github: Layer.Layer<GitHubApp | HttpClient.HttpClient> = Layer.provideMerge(
    fixtureGitHubApp(undefined),
    noNetwork,
  ),
) =>
  Effect.gen(function* () {
    const clock = yield* Clock.Clock;
    const minted = randomUUID();
    let subjects = 0;

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Redis, yield* Redis),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, clock),
      integrationConnectOver(variables, connect),
      github,
      memorySandbox().layer,
    );

    const resolveUserId = (incoming: Request) =>
      Effect.succeed(
        incoming.headers.has("authorization")
          ? Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", ""))
          : Option.fromNullishOr(incoming.headers.get("cookie")?.replace(`${SESSION_COOKIE}=`, "")),
      );

    const groupSeams: IntegrationsRouteSeams = {
      resolveUserId,
      resolveSessionUserId: resolveUserId,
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
      now: () => clock.currentTimeMillisUnsafe(),
    };

    const app = HttpRouter.toWebHandler(
      integrationsApp(groupSeams).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    // SAFETY: the integrations procedures yield the database, Connect, the GitHub App, the clock, and the network alone, which is all a test provides of the web runtime's services.
    const procedureServices = (yield* Effect.context<Layer.Success<typeof services>>().pipe(
      Effect.provide(services),
    )) as Context.Context<WebServices>;

    const procedures = hostedFetchAsClient({
      integrations: integrationsProcedures({
        ...groupSeams,
        integrationReads: { tools: new Map(), unnamed: new Map() },
      }),
    });

    const pages: readonly string[] = [
      HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_BEGIN,
      HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_CONNECTED,
    ];

    const answer = (request: Request): Promise<Response> =>
      pages.includes(new URL(request.url).pathname)
        ? app.handler(request)
        : procedures(request, procedureServices);

    yield* Effect.addFinalizer(() => Effect.promise(() => app.dispose()));
    const refuseCrossSite = cookieOriginGuard(DEPLOYMENT, () => undefined);

    const fetch = (path: string, init: Sent = {}) =>
      Effect.promise(() => {
        const headers = new Headers();

        if (init.userId !== undefined) headers.set("authorization", `Bearer ${init.userId}`);

        if (init.cookieOf !== undefined) headers.set("cookie", sessionCookieOf(init.cookieOf));

        if (init.origin !== undefined) headers.set("origin", init.origin);

        if (init.body !== undefined) headers.set("content-type", "application/json");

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
      ask,
      redirect: (path: string, init: Sent) =>
        Effect.map(fetch(path, init), (response) => response.headers.get("location")),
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
      connectSlack: (userId: string) =>
        ask(`/api/account/integrations/${SLACK}/connect`, { method: "POST", userId }),
    };
  });

const quietGuard = Effect.acquireRelease(
  Effect.sync(() => vi.spyOn(console, "warn").mockImplementation(() => undefined)),
  () => Effect.sync(() => vi.restoreAllMocks()),
);

it.layer(getTestDB())("the integrations an account is offered", (it) => {
  it.effect(
    "a settle a session cookie carries from the deployment's own page settles every sign-in under way, and one from a foreign page is refused before it settles anything",
    () =>
      Effect.gen(function* () {
        yield* quietGuard;
        const group = yield* standing({});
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
    "a sign-in one member began reaches the provider and completes only in that member's own signed-in browser, and a browser signed in as anyone else is asked to sign in",
    () =>
      Effect.gen(function* () {
        const group = yield* standing({});
        const owner = yield* openAccount("ana@forwarded-sign-in.example");
        const other = yield* openAccount("ben@forwarded-sign-in.example");
        const begun = yield* group.connectSlack(owner);
        // SAFETY: a connect answers the address the client opens.
        const opened = new URL((begun.body as { url: string }).url);
        const begin = `${opened.pathname}${opened.search}`;
        const state = opened.searchParams.get("state") ?? assert.fail("no state");
        const callback = `${HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_CONNECTED}?state=${state}`;
        const refused = integrationLandingPath(SLACK, INTEGRATION_LANDING_STATUS.EXPIRED);

        const signIn = `/sign-in?${new URLSearchParams({ return: begin })}`;

        assert.equal(yield* group.redirect(begin, {}), signIn);
        assert.equal(yield* group.redirect(begin, { cookieOf: other }), signIn);
        assert.equal(yield* group.redirect(callback, {}), refused);
        assert.equal(yield* group.redirect(callback, { cookieOf: other }), refused);

        assert.equal(
          new URL((yield* group.redirect(begin, { cookieOf: owner })) ?? "").origin,
          "https://vercel.com",
        );
        assert.equal(
          yield* group.redirect(callback, { cookieOf: owner }),
          integrationLandingPath(SLACK, INTEGRATION_LANDING_STATUS.CONNECTED),
        );
      }),
  );

  it.effect(
    "a connect naming no workspace lands in the member's most recently active one, one naming another of theirs mints its own grant there, and one naming a workspace they are not in is not found",
    () =>
      Effect.gen(function* () {
        const group = yield* standing({});
        const owner = yield* openAccount("di@workspace-connect.example");
        const stranger = yield* openAccount("ed@workspace-connect.example");
        const quiet = yield* openWorkspace(owner);
        const active = yield* openWorkspace(owner);
        yield* openAgentOnOwnTask(owner, active);

        const connectIn = (workspaceId: string) =>
          group.ask(`/api/account/integrations/${SLACK}/connect?workspaceId=${workspaceId}`, {
            method: "POST",
            userId: owner,
          });

        const subjectsIn = (organizationId: string) =>
          Effect.map(readIntegrationConnections({ organizationId, userId: owner }), (rows) =>
            rows.map((row) => row.connectSubject),
          );

        assert.equal((yield* group.connectSlack(owner)).status, HOSTED_HTTP_STATUS.OK);
        assert.equal((yield* connectIn(quiet)).status, HOSTED_HTTP_STATUS.OK);
        const [activeSubject] = yield* subjectsIn(active);
        const [quietSubject] = yield* subjectsIn(quiet);

        assert.ok(activeSubject !== undefined && quietSubject !== undefined);
        assert.notEqual(activeSubject, quietSubject);
        assert.notEqual(activeSubject, owner);
        assert.deepEqual(yield* connectIn(yield* openWorkspace(stranger)), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
      }),
  );

  it.effect(
    "a sign-in Vercel Connect could not begin is ended, so it neither stays pending nor settles later",
    () =>
      Effect.gen(function* () {
        const group = yield* standing({}, { unreachable: true });
        const owner = yield* openAccount("cy@unreachable-connect.example");
        const begun = yield* group.connectSlack(owner);
        // SAFETY: a connect answers the address the client opens.
        const opened = new URL((begun.body as { url: string }).url);

        assert.equal(
          yield* group.redirect(`${opened.pathname}${opened.search}`, { cookieOf: owner }),
          integrationLandingPath(SLACK, INTEGRATION_LANDING_STATUS.UNAVAILABLE),
        );

        const { body } = yield* group.ask(HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS, {
          userId: owner,
        });

        assert.equal(statusIn(body, SLACK), INTEGRATION_STATUS.DISCONNECTED);
      }),
  );

  it.effect(
    "a procedure's refusals are byte for byte the old group's: each bare, under no cache header, and the caller read before the provider or the body",
    () =>
      Effect.gen(function* () {
        const group = yield* standing({ NOTION_ALLOWED_ACCOUNTS: "@elsewhere.example" });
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

  it.effect(
    "a GitHub account connected before its login was kept is named by a settle, never by a cookie's read, and only to its own member",
    () =>
      Effect.gen(function* () {
        const asked: string[] = [];

        const github = fakeGitHub(async ({ url }) => {
          asked.push(new URL(url).pathname);

          return Response.json({ id: Number(GITHUB_FIXTURE_MEMBER.ID), login: "octocat" });
        });

        const group = yield* standing({}, {}, github.layer);
        const owner = yield* openGithubUser();
        const other = yield* openAccount("flo@github-login.example");

        for (const userId of [owner, other]) yield* openWorkspace(userId);

        const read = (cookieOf: string) =>
          Effect.map(group.ask(INTEGRATIONS_PATH.GITHUB, { cookieOf }), ({ body }) => body);

        const settle = (cookieOf: string) =>
          Effect.map(
            group.ask(HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_SETTLE, {
              method: "POST",
              cookieOf,
              origin: ORIGIN,
            }),
            ({ body }) => Schema.decodeUnknownSync(integrationStatusesAnswerSchema)(body).accounts,
          );

        assert.deepEqual(yield* read(owner), { status: INTEGRATION_STATUS.CONNECTED });
        assert.deepEqual(asked, []);

        const named = [
          {
            provider: INTEGRATION_PROVIDER.GITHUB,
            connection: "github",
            label: "octocat",
            status: INTEGRATION_STATUS.CONNECTED,
          },
        ];

        assert.deepEqual(yield* settle(owner), named);
        assert.deepEqual(yield* settle(owner), named);
        assert.deepEqual(asked, ["/user"]);
        assert.deepEqual(yield* read(owner), {
          status: INTEGRATION_STATUS.CONNECTED,
          login: "octocat",
        });

        assert.equal(yield* settle(other), undefined);
        assert.deepEqual(yield* read(other), { status: INTEGRATION_STATUS.DISCONNECTED });
      }),
  );
});
