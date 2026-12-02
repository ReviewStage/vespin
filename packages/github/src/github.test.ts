/**
 * github.test.ts -- the GitHub service over a fake HttpClient: what it sends, what a refusal holds, and conditional requests.
 */

import { generateKeyPairSync } from "node:crypto";
import { assert, describe, it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import Bottleneck from "bottleneck";
import { Context, Duration, Effect, Layer, Redacted, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { TestClock } from "effect/testing";
import { GitHub, type InstallationGrant } from "./github.js";
import { type GitHubHold, GitHubHoldStore } from "./github-hold-store.js";
import type { GitHubRateScope } from "./github-identity.js";

const API = "https://api.github.com";
const REPOSITORY = { owner: "octo", repo: "hello" } as const;
const REPOSITORY_URL = `${API}/repos/octo/hello`;

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const Repository = Schema.Struct({ full_name: Schema.String });

/** Whose fiber context a request went out under: the layer's, unless a caller names itself. */
const CALLER_HEADER = "x-test-caller";
const Caller = Context.Reference<string>("github.test/Caller", { defaultValue: () => "layer" });

/** One request the fake was sent, whose context it went out under, and the signal that aborts it. */
interface Sent {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
  readonly caller: string;
  readonly signal: AbortSignal | null | undefined;
}

type Answer = (sent: Sent) => Response | Promise<Response>;

/** The holds as one shared store would keep them, in memory, keyed by the scope's own fields. */
function memoryHoldStore(): Layer.Layer<GitHubHoldStore> {
  const holds = new Map<string, GitHubHold>();
  const keyOf = (scope: GitHubRateScope) => JSON.stringify(scope);

  return Layer.succeed(
    GitHubHoldStore,
    GitHubHoldStore.of({
      read: (scope) => Effect.sync(() => holds.get(keyOf(scope))),
      hold: (scope, now, waits) =>
        Effect.sync(() => {
          const standing = holds.get(keyOf(scope));
          const holding = standing !== undefined && standing.heldUntil > now;
          const strikes = (standing?.strikes ?? 0) + (holding ? 0 : 1);
          const wait = waits[Math.min(strikes, waits.length) - 1] ?? waits[0];
          const until = Math.max(standing?.heldUntil.getTime() ?? 0, now.getTime() + wait);
          const hold = { heldUntil: new Date(until), strikes };
          holds.set(keyOf(scope), hold);

          return hold;
        }),
      lift: (scope, now) =>
        Effect.sync(() => {
          const standing = holds.get(keyOf(scope));

          if (standing !== undefined && standing.heldUntil <= now) holds.delete(keyOf(scope));
        }),
    }),
  );
}

/** A JSON body GitHub answers with, as the fakes here write them. */
type AnswerBody = Readonly<Record<string, string | Readonly<Record<string, string>>>>;

function json(body: AnswerBody, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers });
}

/** A mint of an installation token, answered for whichever installation asked. */
function minted(sent: Sent): Response | undefined {
  const mint = /\/app\/installations\/(\d+)\/access_tokens$/u.exec(sent.url);

  if (mint === null || sent.method !== "POST") return undefined;

  return json(
    {
      token: `ghs_installation_${mint[1]}`,
      expires_at: "2099-01-01T00:00:00Z",
      permissions: { contents: "read" },
      repository_selection: "all",
    },
    201,
  );
}

/** The service over a fake that records what it was sent and answers by `answer`. */
function harness(answer: Answer) {
  const sent: Sent[] = [];

  const fake = fakeHttpClientLayer((url, init) => {
    const headers = new Headers(init.headers);

    const request = {
      method: init.method ?? "GET",
      url,
      headers,
      caller: headers.get(CALLER_HEADER) ?? "",
      signal: init.signal,
    };

    sent.push(request);

    return minted(request) ?? answer(request);
  });

  // Note that the client marks each request with the `Caller` of the fiber context it runs under.
  const http = Layer.effect(
    HttpClient.HttpClient,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;

      return HttpClient.mapRequestEffect(client, (request) =>
        Effect.gen(function* () {
          return HttpClientRequest.setHeader(request, CALLER_HEADER, yield* Caller);
        }),
      );
    }),
  ).pipe(Layer.provide(fake));

  const layer = GitHub.layer({
    appId: 1,
    privateKey: Redacted.make(privateKey),
    userAgent: "github-module-test",
    throttleGroups: { write: new Bottleneck.Group({ maxConcurrent: 1 }) },
  }).pipe(Layer.provide(Layer.mergeAll(http, memoryHoldStore())));

  /** The requests sent for the repository, as each installation or member asked them. */
  const reads = () => sent.filter((request) => request.url === REPOSITORY_URL);

  return { sent, reads, layer };
}

const installation = (installationId: number): InstallationGrant => ({ installationId });

const readRepository = (client: GitHub["Service"]["asApp"]) =>
  client.request("GET /repos/{owner}/{repo}", REPOSITORY);

describe("GitHub", () => {
  it.effect("sends through the HttpClient in context, following a redirect", () => {
    const moved = `${API}/repositories/42`;

    const { sent, layer } = harness((request) =>
      request.url === REPOSITORY_URL
        ? new Response(null, { status: 301, headers: { location: moved } })
        : json({ full_name: "octo/hello" }),
    );

    return Effect.gen(function* () {
      const github = yield* GitHub;
      const answer = yield* readRepository(github.asMember(Redacted.make("gho_member")));

      assert.deepStrictEqual(Schema.decodeUnknownSync(Repository)(answer.data), {
        full_name: "octo/hello",
      });
      assert.deepStrictEqual(
        sent.map((request) => request.url),
        [REPOSITORY_URL, moved],
      );
      assert.strictEqual(sent[0]?.headers.get("authorization"), "token gho_member");
      assert.strictEqual(sent[0]?.headers.get("x-github-api-version"), "2022-11-28");
    }).pipe(Effect.provide(layer));
  });

  it.effect("hands out an installation token, reusing it while it has time left", () => {
    const { sent, layer } = harness(() => json({ full_name: "octo/hello" }));

    return Effect.gen(function* () {
      const github = yield* GitHub;
      const first = yield* github.installationToken(installation(3));
      const again = yield* github.installationToken(installation(3));

      assert.strictEqual(Redacted.value(first.token), "ghs_installation_3");
      assert.strictEqual(Redacted.value(again.token), "ghs_installation_3");
      assert.strictEqual(first.expiresAt.toISOString(), "2099-01-01T00:00:00.000Z");
      assert.strictEqual(sent.length, 1);
    }).pipe(Effect.provide(layer));
  });

  it.effect("mints a fresh installation token when the kept one has too little time left", () => {
    const { sent, layer } = harness(() => json({ full_name: "octo/hello" }));

    return Effect.gen(function* () {
      const github = yield* GitHub;
      yield* github.installationToken(installation(4));
      // Five minutes before the fake's expiry: too little for ten minutes, enough for four.
      yield* TestClock.setTime(
        Date.parse("2099-01-01T00:00:00Z") - Duration.toMillis(Duration.minutes(5)),
      );
      yield* github.installationToken(installation(4), { minimumLifetime: Duration.minutes(4) });
      yield* github.installationToken(installation(4), { minimumLifetime: Duration.minutes(10) });

      assert.strictEqual(sent.length, 2);
    }).pipe(Effect.provide(layer));
  });

  it.effect(
    "fails a listing that still names a next page at its bound, rather than answering part of it",
    () => {
      const { layer } = harness((request) =>
        Response.json([{ name: "main" }], {
          headers: { link: `<${request.url.split("?")[0]}?page=9>; rel="next"` },
        }),
      );

      return Effect.gen(function* () {
        const github = yield* GitHub;

        const listed = yield* github
          .asMember(Redacted.make("gho_member"))
          .paginate("GET /repos/{owner}/{repo}/branches", REPOSITORY, { maxPages: 2 })
          .pipe(Effect.flip);

        assert.strictEqual(listed._tag, "GitHubUnreadable");
      }).pipe(Effect.provide(layer));
    },
  );
});
