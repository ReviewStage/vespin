import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { account, user } from "@repo/database/schemas/auth";
import { githubPersonalToken } from "@repo/database/schemas/github-personal-token";
import { getTestDB } from "@repo/database/testing";
import {
  GITHUB_TOKEN_STATUS,
  type GitHubTokenAnswer,
  githubTokenAnswerSchema,
} from "@repo/features/github-token-wire";
import { MEMBER_TOKEN_ABSENCE } from "@repo/github";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Cause, Clock, Effect, Layer, Logger, Option, Redacted, Result } from "effect";
import { SqlClient } from "effect/sql";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { sentryLogger } from "../observability/sentry.js";
import { fixtureGitHubApp, GITHUB_APP_SETTINGS } from "../testing/github-app-fake.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { memberGitHubToken } from "./github-token.js";
import { githubTokenProcedures } from "./github-token-procedures.js";

const ORIGIN = "https://app.test";
const TOKEN_PATH = "/api/github/token";
const RING = `1:${Buffer.alloc(32, 1).toString("base64")}`;
const GITHUB_ID = 4242;
const EXPIRES = "2026-12-01 12:00:00 UTC";

const classic = (tail: string) => `ghp_${"0".repeat(32)}${tail}`;

const TOKEN = {
  GOOD: classic("good"),
  REFUSED: classic("rfsd"),
  NO_REPO: classic("nrpo"),
  OTHER: classic("othr"),
  FINE_GRAINED: `github_pat_${"0".repeat(30)}fine`,
} as const;

const ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: Redacted.make(RING),
};

function github(token: string): Response {
  const user = (id: number, scopes: string) =>
    new Response(JSON.stringify({ id, login: `login-${id}` }), {
      headers: {
        "content-type": "application/json",
        "x-oauth-scopes": scopes,
        "github-authentication-token-expiration": EXPIRES,
      },
    });

  switch (token) {
    case TOKEN.GOOD:
      return user(GITHUB_ID, "repo, workflow");
    case TOKEN.NO_REPO:
      return user(GITHUB_ID, "read:user");
    case TOKEN.OTHER:
      return user(GITHUB_ID + 1, "repo");
    default:
      return jsonResponse({}, HTTP_STATUS.UNAUTHORIZED);
  }
}

function tokenRequest(
  userId: string | undefined,
  method: string,
  body?: WireBoundaryInput,
): Request {
  return new Request(new URL(TOKEN_PATH, ORIGIN), {
    method,
    headers: {
      ...(userId === undefined ? undefined : { authorization: `Bearer ${userId}` }),
      ...(body === undefined ? undefined : { "content-type": "application/json" }),
    },
    ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
  });
}

const openMembers = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;

  for (const id of [owner]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  yield* db.insert(account).values({
    id: randomUUID(),
    accountId: String(GITHUB_ID),
    providerId: "github",
    userId: owner,
    updatedAt: new Date(0),
  });

  const fake = recordingHttpClient((request) =>
    github(request.authorization?.replace(/^(?:Bearer|token) /iu, "") ?? ""),
  );

  const procedures = githubTokenProcedures({
    resolveUserId: (incoming) =>
      Effect.succeed(
        Option.fromNullishOr(
          incoming.headers.get("authorization")?.replace(/^Bearer /u, "") || undefined,
        ),
      ),
  });

  const logged: string[] = [];

  const recorder = Logger.make(({ message, cause }) => {
    logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
  });

  const send = (request: Request, environment: HostedEnvironmentValues = ENVIRONMENT) =>
    Effect.gen(function* () {
      const services = Layer.mergeAll(
        Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
        Layer.succeed(Database, db),
        Layer.succeed(Clock.Clock, yield* Clock.Clock),
        Layer.succeed(HostedEnvironment, environment),
        fake.layer,
        Layer.provide(fixtureGitHubApp(GITHUB_APP_SETTINGS), fake.layer),
        ANALYTICS.layer,
        Logger.layer([recorder, sentryLogger]),
      );

      const response = yield* hostedAnswer({ githubToken: procedures }, services, request);
      const text = yield* Effect.promise(() => response.text());

      // SAFETY: the route answers JSON; the test compares it as the wire value it is.
      return {
        status: response.status,
        body: JSON.parse(text) as WireBoundaryInput,
        text,
        contentType: response.headers.get("content-type"),
        cacheControl: response.headers.get("cache-control"),
      };
    });

  const ask = (userId: string | undefined, method = "GET", body?: WireBoundaryInput) =>
    send(tokenRequest(userId, method, body));

  return { owner, ask, send, checks: fake.requests, logged };
});

const ANALYTICS = recordingProductAnalytics();

const countedFor = (userId: string) =>
  ANALYTICS.recorded.filter((event) => event.userId === userId);

function answerOf(answered: { status: number; body: WireBoundaryInput }): GitHubTokenAnswer {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(githubTokenAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

it.layer(getTestDB())("the GitHub token procedures", (it) => {
  it.effect(
    "a token GitHub accepts as the member's own is kept sealed, answered as a summary, opened by the service's read, and removed",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, ask, checks } = yield* openMembers;

        const saved = yield* ask(owner, "PUT", { token: TOKEN.GOOD });
        const read = yield* ask(owner);
        assert.deepEqual(
          countedFor(owner),
          [{ name: SERVER_EVENT.GITHUB_TOKEN_SAVE, userId: owner, properties: {} }],
          "a save is counted once, a read none",
        );

        const opened = yield* memberGitHubToken(owner).pipe(
          Effect.provideService(HostedEnvironment, ENVIRONMENT),
        );

        const rows = yield* db
          .select()
          .from(githubPersonalToken)
          .where(eq(githubPersonalToken.userId, owner));

        const { token } = answerOf(saved);
        assert.deepEqual(token && { ...token, statusAt: 0, addedAt: 0 }, {
          login: `login-${GITHUB_ID}`,
          hint: "ghp_…good",
          status: GITHUB_TOKEN_STATUS.VERIFIED,
          statusAt: 0,
          addedAt: 0,
          expiresAt: Date.parse("2026-12-01T12:00:00Z"),
        });
        assert.deepEqual(answerOf(read), answerOf(saved));
        assert.deepEqual(
          [saved.contentType, saved.cacheControl],
          ["application/json", "private, no-store"],
          "answered as the old group answered, never kept by a cache",
        );
        assert.equal(saved.text, JSON.stringify(saved.body), "the wire's own bytes, no more");
        assert.deepEqual(
          checks.map((check) => [
            check.method,
            check.url,
            check.authorization,
            check.accept,
            check.headers.get("x-github-api-version"),
          ]),
          [
            [
              "GET",
              "https://api.github.com/user",
              `token ${TOKEN.GOOD}`,
              "application/vnd.github.v3+json",
              "2022-11-28",
            ],
          ],
          "the save asks GitHub once, the documented way",
        );

        for (const text of [saved.text, read.text, JSON.stringify(rows)]) {
          assert.ok(!text.includes(TOKEN.GOOD), "no answer or column holds the token");
        }

        if (Result.isFailure(opened)) return assert.fail(`not opened: ${opened.failure}`);
        assert.equal(Redacted.value(opened.success.token), TOKEN.GOOD);

        yield* opened.success.markInvalid;

        const afterUse = yield* memberGitHubToken(owner).pipe(
          Effect.provideService(HostedEnvironment, ENVIRONMENT),
        );

        assert.deepEqual(afterUse, Result.fail(MEMBER_TOKEN_ABSENCE.INVALID));
        assert.equal(answerOf(yield* ask(owner)).token?.status, GITHUB_TOKEN_STATUS.INVALID);

        assert.deepEqual(answerOf(yield* ask(owner, "DELETE")), { token: null });

        const removed = yield* memberGitHubToken(owner).pipe(
          Effect.provideService(HostedEnvironment, ENVIRONMENT),
        );

        assert.deepEqual(removed, Result.fail(MEMBER_TOKEN_ABSENCE.NONE));
      }),
  );

  it.effect(
    "an unsigned caller is refused whatever it carries, and a method the path does not answer is not taken",
    () =>
      Effect.gen(function* () {
        const { owner, ask, checks } = yield* openMembers;

        const ofAnswer = (answered: { status: number; body: WireBoundaryInput }) => ({
          status: answered.status,
          body: answered.body,
        });

        const unsigned = {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        };

        assert.deepEqual(ofAnswer(yield* ask(undefined)), unsigned);
        assert.deepEqual(ofAnswer(yield* ask(undefined, "PUT", { token: TOKEN.GOOD })), unsigned);
        assert.deepEqual(ofAnswer(yield* ask(undefined, "PUT", { nope: true })), unsigned);
        assert.deepEqual(ofAnswer(yield* ask(undefined, "DELETE")), unsigned);
        assert.deepEqual(ofAnswer(yield* ask(owner, "POST", { token: TOKEN.GOOD })), {
          status: HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
          body: { error: HOSTED_API_ERROR.METHOD_NOT_ALLOWED },
        });
        assert.deepEqual(checks, [], "nothing unsigned or untaken reaches GitHub");
      }),
  );

  it.effect(
    "no refusal of a save carries the token, in its body or anything logged, whichever check refused it",
    () =>
      Effect.gen(function* () {
        const { owner, ask, send, logged } = yield* openMembers;
        const tooLong = `${TOKEN.GOOD}${"x".repeat(300)}`;
        const padded = JSON.stringify({ token: `${TOKEN.GOOD}${" ".repeat(1_100)}` });
        const refusal = (status: number, error: string) => ({ status, body: { error } });
        const invalid = refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);

        const unavailable = refusal(
          HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
          HOSTED_API_ERROR.UNAVAILABLE,
        );

        const refusals = [
          [yield* ask(owner, "PUT", { token: tooLong }), invalid],
          [yield* ask(owner, "PUT", { token: `${TOKEN.GOOD} ${TOKEN.GOOD}` }), invalid],
          [yield* ask(owner, "PUT", { token: TOKEN.GOOD, scopes: TOKEN.GOOD }), invalid],
          [yield* ask(owner, "PUT", [TOKEN.GOOD]), invalid],
          [
            yield* send(
              new Request(new URL(TOKEN_PATH, ORIGIN), {
                method: "PUT",
                headers: {
                  authorization: `Bearer ${owner}`,
                  "content-type": "application/json",
                  "content-length": String(Buffer.byteLength(padded)),
                },
                body: padded,
              }),
            ),
            refusal(HOSTED_HTTP_STATUS.PAYLOAD_TOO_LARGE, HOSTED_API_ERROR.REQUEST_TOO_LARGE),
          ],
          [
            yield* send(tokenRequest(owner, "PUT", { token: TOKEN.GOOD }), {
              ...ENVIRONMENT,
              providerKeyEncryptionKeys: undefined,
            }),
            unavailable,
          ],
          [
            yield* send(tokenRequest(owner, "PUT", { token: TOKEN.GOOD }), {
              ...ENVIRONMENT,
              providerKeyEncryptionKeys: Redacted.make("1:not-a-key-at-all"),
            }),
            unavailable,
          ],
        ] as const;

        for (const [answered, expected] of refusals) {
          assert.deepEqual({ status: answered.status, body: answered.body }, expected);

          for (const token of [TOKEN.GOOD, tooLong]) {
            assert.ok(!answered.text.includes(token), "no refusal's body carries the token");
          }
        }

        assert.ok(
          logged.every((line) => !line.includes(TOKEN.GOOD) && !line.includes("not-a-key")),
          "no line logs the token or the ring",
        );
      }),
  );

  it.effect(
    "a save the store refuses carries the token in no answer, log line, or error report",
    () =>
      Effect.gen(function* () {
        const { ask, logged } = yield* openMembers;
        const sentry = recordingSentry();
        const unheld = `user-${randomUUID()}`;

        const answered = yield* ask(unheld, "PUT", { token: TOKEN.GOOD }).pipe(
          Effect.provide(sentry.layer),
        );

        const reported = sentry.sent.map((item) => item.text);
        assert.equal(answered.status, HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE);
        assert.ok(logged.some((line) => line.includes("Hosted store unavailable")));
        assert.ok(reported.some((text) => text.includes("Hosted store unavailable")));

        for (const text of [answered.text, ...logged, ...reported]) {
          assert.ok(!text.includes(TOKEN.GOOD));
        }
      }),
  );
  it.effect.each([
    { path: "fine-grained", token: TOKEN.FINE_GRAINED, rejection: "fine_grained" },
    { path: "invalid by GitHub", token: TOKEN.REFUSED, rejection: "invalid" },
  ] as const)(
    "a token rejected as $path is logged and counted by its rejection alone",
    ({ token, rejection }) =>
      Effect.gen(function* () {
        const { owner, ask, logged } = yield* openMembers;

        const answered = answerOf(yield* ask(owner, "PUT", { token }));

        assert.equal(answered.rejected, rejection);
        assert.deepEqual(countedFor(owner), [
          { name: SERVER_EVENT.GITHUB_TOKEN_REJECT, userId: owner, properties: { rejection } },
        ]);
        assert.ok(
          logged.some((line) =>
            line.startsWith(JSON.stringify(["a GitHub token was rejected", { rejection }])),
          ),
        );
        assert.ok(logged.every((line) => !line.includes(token)));
      }),
  );
});
