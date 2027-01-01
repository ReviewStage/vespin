import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { noDatabase } from "@repo/database/testing/no-database";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import type { WireRecord } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { type Context, Effect, Layer, Option, Redacted } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { eventsProcedures } from "./events-procedures.js";

const EVENTS = "https://app.test/api/events";
const JSON_TYPE = "application/json";

const RECORDING: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  posthogProjectApiKey: Redacted.make("phc_project"),
};

const EVENTS_BATCH = {
  events: [
    {
      name: PRODUCT_EVENT.APP_LAUNCH,
      at: Date.parse("2026-08-19T12:00:00.000Z"),
      properties: { app_version: "0.2.0" },
    },
  ],
};

const BATCH = JSON.stringify(EVENTS_BATCH);

interface Bytes {
  readonly status: number;
  readonly contentType: string | null;
  readonly cacheControl: string | null;
  readonly text: string;
}

function refused(status: number, error: string): Bytes {
  return { status, contentType: JSON_TYPE, cacheControl: null, text: JSON.stringify({ error }) };
}

function request(body = BATCH): Request {
  return new Request(EVENTS, {
    method: "POST",
    headers: { "content-type": JSON_TYPE },
    body,
  });
}

function upstream(status = 200) {
  const forwarded: string[] = [];

  const layer = fakeHttpClientLayer((_url, init) => {
    forwarded.push(String(init.body));

    return new Response("{}", { status });
  });

  return { layer, forwarded };
}

function bytes(
  incoming: Request,
  environment: HostedEnvironmentValues,
  processor: Layer.Layer<HttpClient.HttpClient>,
  userId?: string,
) {
  return Effect.gen(function* () {
    const context = yield* Effect.context<HostedEnvironment | DatabaseServices>().pipe(
      Effect.provide(Layer.mergeAll(Layer.succeed(HostedEnvironment, environment), processor)),
    );

    const handle = hostedFetchAsClient({
      events: eventsProcedures({
        resolveUserId: () => Effect.succeed(Option.fromUndefinedOr(userId)),
      }),
    });

    // SAFETY: the procedure yields the environment, the processor's client, and the database alone, which is all a test provides of the web runtime's services.
    const webServices = context as Context.Context<WebServices>;
    const response = yield* Effect.promise(() => handle(incoming, webServices));

    return {
      status: response.status,
      contentType: response.headers.get("content-type"),
      cacheControl: response.headers.get("cache-control"),
      text: yield* Effect.promise(() => response.text()),
    } satisfies Bytes;
  });
}

it.effect("an unsigned caller is refused before its batch is read", () =>
  Effect.gen(function* () {
    const posthog = upstream();
    const invalidToken = refused(HOSTED_HTTP_STATUS.UNAUTHORIZED, "invalid-token");

    assert.deepEqual(yield* bytes(request(), RECORDING, posthog.layer), invalidToken);
    assert.deepEqual(
      yield* bytes(request('{"events":"none"}'), RECORDING, posthog.layer),
      invalidToken,
    );
    assert.deepEqual(yield* bytes(request(), noHostedEnvironment, posthog.layer), invalidToken);
    assert.equal(posthog.forwarded.length, 0);
  }).pipe(Effect.provide(noDatabase)),
);

const postedFor = (userId: string, said: WireRecord = {}) =>
  Effect.gen(function* () {
    const posthog = upstream();
    const body = JSON.stringify({ ...EVENTS_BATCH, ...said });
    const answer = yield* bytes(request(body), RECORDING, posthog.layer, userId);

    assert.deepEqual(JSON.parse(answer.text), { accepted: 1 });
    assert.equal(posthog.forwarded.length, 1);

    return JSON.parse(posthog.forwarded[0] ?? "{}").batch[0].properties;
  });

it.layer(getTestDB())("the workspace a batch is counted for", (it) => {
  it.effect("a member of several workspaces is counted in the one the client names", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const first = yield* openWorkspace(userId);
      const second = yield* openWorkspace(userId);

      for (const workspaceId of [first, second]) {
        const { $groups } = yield* postedFor(userId, { workspaceId });
        assert.deepEqual($groups, { workspace: workspaceId });
      }
    }),
  );

  it.effect(
    "a client that names none is counted in its only workspace, or in none of several",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const only = yield* openWorkspace(userId);
        assert.deepEqual((yield* postedFor(userId)).$groups, { workspace: only });

        yield* openWorkspace(userId);
        assert.equal((yield* postedFor(userId)).$groups, undefined);
      }),
  );

  it.effect("another user cannot count events in a workspace they are not in", () =>
    Effect.gen(function* () {
      const theirs = yield* openWorkspace(yield* openAccount);
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);

      const properties = yield* postedFor(stranger, { workspaceId: theirs });
      assert.equal(properties.$groups, undefined);
      assert.ok(!JSON.stringify(properties).includes(theirs));
    }),
  );

  it.effect("the machine a batch names reaches PostHog", () =>
    Effect.gen(function* () {
      const build = { os: "darwin", os_arch: "arm64" };
      const { os, os_arch } = yield* postedFor(yield* openAccount, { build });
      assert.deepEqual({ os, os_arch }, build);
    }),
  );
});
