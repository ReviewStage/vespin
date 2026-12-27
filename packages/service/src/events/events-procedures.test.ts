import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { noDatabase } from "@repo/database/testing/no-database";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { type Context, Effect, Layer, Redacted } from "effect";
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

const BATCH = JSON.stringify({
  events: [
    {
      name: PRODUCT_EVENT.APP_LAUNCH,
      at: Date.parse("2026-08-19T12:00:00.000Z"),
      properties: { app_version: "0.2.0" },
    },
  ],
});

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
) {
  return Effect.gen(function* () {
    const context = yield* Effect.context<HostedEnvironment>().pipe(
      Effect.provide(
        Layer.mergeAll(Layer.succeed(HostedEnvironment, environment), processor, noDatabase),
      ),
    );

    const handle = hostedFetchAsClient({
      events: eventsProcedures({
        resolveUserId: () => Effect.succeedNone,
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
  }),
);
