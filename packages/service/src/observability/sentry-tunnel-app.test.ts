import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SENTRY_TUNNEL } from "@repo/features/sentry-tunnel";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse, HttpRouter } from "effect/http";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { sentryTunnelApp } from "./sentry-tunnel-app.js";

const DSN = "https://key@sentry.test/1";

const BUSY_PROFILE_BYTES = 2 * 1024 * 1024;

function envelopeOf(bytes: number): string {
  return `${JSON.stringify({ dsn: DSN })}\n`.padEnd(bytes, "x");
}

it.effect("a busy tab's profile reaches Sentry, and a body past the tunnel's limit does not", () =>
  Effect.gen(function* () {
    const forwarded: [url: string, bytes: number | undefined][] = [];

    const sentry = HttpClient.make((request) =>
      Effect.sync(() => {
        const { body } = request;
        forwarded.push([request.url, "contentLength" in body ? body.contentLength : undefined]);

        return HttpClientResponse.fromWeb(request, new Response(null, { status: 200 }));
      }),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      sentryTunnelApp().pipe(
        HttpRouter.provideRequest(
          Layer.merge(
            Layer.succeed(HttpClient.HttpClient, sentry),
            ConfigProvider.layer(ConfigProvider.fromUnknown({ SENTRY_DSN: DSN })),
          ),
        ),
      ),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => dispose()));

    const statusOf = (bytes: number) =>
      Effect.promise(async () => {
        const url = `https://app.test${SENTRY_TUNNEL.ROUTE}`;

        return (await handler(new Request(url, { method: "POST", body: envelopeOf(bytes) })))
          .status;
      });

    assert.equal(yield* statusOf(BUSY_PROFILE_BYTES), HOSTED_HTTP_STATUS.OK);
    assert.equal(
      yield* statusOf(SENTRY_TUNNEL.MAX_BODY_BYTES + 1),
      HOSTED_HTTP_STATUS.PAYLOAD_TOO_LARGE,
    );
    assert.deepEqual(forwarded, [["https://sentry.test/api/1/envelope/", BUSY_PROFILE_BYTES]]);
  }),
);
