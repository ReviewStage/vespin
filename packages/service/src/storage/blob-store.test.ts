import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ConfigProvider, Effect, Fiber, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from "undici";
import { vi } from "vitest";
import { ownAttributes, sentMetrics } from "../testing/sent-metrics.js";
import { recordingSentry, sentOfType } from "../testing/sentry-transport.js";
import {
  BlobStore,
  type BlobStoreValues,
  blobStoreFromEnvironment,
  PublicBlobStore,
  publicBlobStoreFromEnvironment,
} from "./blob-store.js";

const STORE_ID = "fixturestore";
const TOKEN = `vercel_blob_rw_${STORE_ID}_fixturesecret`;
const PATHNAME = "attachments/fixture-object";
const CONTENT = "fixture-content";
const BYTES = new TextEncoder().encode(CONTENT);
const API = "https://vercel.com";
const OBJECTS = `https://${STORE_ID}.private.blob.vercel-storage.com`;
const OBJECT_URL = `${OBJECTS}/${PATHNAME}`;

const STORED = {
  url: OBJECT_URL,
  downloadUrl: `${OBJECT_URL}?download=1`,
  pathname: PATHNAME,
  contentType: "text/plain",
  contentDisposition: "inline",
  etag: '"1"',
};

const environment = (values: Record<string, string>) =>
  Layer.mergeAll(blobStoreFromEnvironment, publicBlobStoreFromEnvironment).pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(values))),
  );

const configured = environment({ BLOB_STORE_ID: STORE_ID, PUBLIC_ASSETS_READ_WRITE_TOKEN: TOKEN });

const mockedNetwork = Effect.acquireRelease(
  Effect.sync(() => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", TOKEN);
    vi.stubEnv("VERCEL_OIDC_TOKEN", undefined);
    vi.stubEnv("VERCEL_BLOB_RETRIES", "0");
    const standing = getGlobalDispatcher();
    const agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);

    return { agent, standing };
  }),
  ({ agent, standing }) =>
    Effect.promise(() => {
      setGlobalDispatcher(standing);

      return agent.close();
    }),
).pipe(Effect.map(({ agent }) => agent));

const measured = Effect.fnUntraced(function* <E>(
  run: Effect.Effect<unknown, E>,
  store: Layer.Layer<never> = configured,
) {
  const sentry = recordingSentry();
  yield* run.pipe(Effect.exit, Effect.provide(store), Effect.provide(sentry.layer));

  const metrics = sentMetrics(sentry)
    .filter(({ name }) => name.startsWith("app.blob."))
    .map(({ name, value, unit, attributes }) => [name, value, unit, ownAttributes(attributes)]);

  const spans = sentOfType(sentry.sent, "span")
    .flatMap(({ text }) => JSON.parse(text).items)
    .filter(({ name }) => /BlobStore\./.test(name));

  const text = JSON.stringify([spans, sentOfType(sentry.sent, "trace_metric")]);

  for (const secret of [PATHNAME, STORE_ID, "fixturesecret", CONTENT, "https://vercel.com"]) {
    assert.ok(!text.includes(secret), `telemetry carries ${secret}`);
  }

  return {
    metrics,
    spans: spans.map(({ name, attributes }) => [name, attributes.op?.value]),
  };
});

const through = <A, E>(use: (store: BlobStoreValues) => Effect.Effect<A, E>) =>
  Effect.flatMap(BlobStore, use);

const duration = (op: string, value = 0) => ["app.blob.duration_ms", value, "millisecond", { op }];
const size = (op: string) => ["app.blob.bytes", BYTES.byteLength, "byte", { op }];
const error = (op: string, code: string) => ["app.blob.errors", 1, undefined, { op, code }];

it.effect("a stored object's put, get, and delete report their time and known size", () =>
  Effect.gen(function* () {
    const agent = yield* mockedNetwork;
    const api = agent.get(API);
    const isPut = { path: (path: string) => path.startsWith("/api/blob"), method: "PUT" };
    api.intercept(isPut).reply(200, STORED).times(2);
    api
      .intercept({ path: (path) => path.startsWith("/api/blob/delete"), method: "POST" })
      .reply(200, {});
    agent
      .get(OBJECTS)
      .intercept({ path: `/${PATHNAME}`, method: "GET" })
      .reply(200, CONTENT, {
        headers: { "content-length": String(BYTES.byteLength), "content-type": "text/plain" },
      })
      .times(2);

    const { metrics, spans } = yield* measured(
      Effect.gen(function* () {
        const store = yield* BlobStore;
        yield* store.put(PATHNAME, BYTES, "text/plain");
        yield* (yield* PublicBlobStore).put(PATHNAME, BYTES, "text/plain");
        assert.deepEqual(Option.getOrThrow(yield* store.get(PATHNAME)), BYTES);
        const { stream } = Option.getOrThrow(yield* store.stream(PATHNAME));
        yield* Effect.promise(() => stream.cancel());
        yield* store.delete([PATHNAME]);
      }).pipe(Effect.orDie),
    );

    assert.deepEqual(metrics, [
      duration("put"),
      size("put"),
      duration("put"),
      size("put"),
      duration("get"),
      size("get"),
      duration("get"),
      size("get"),
      duration("del"),
    ]);
    assert.deepEqual(spans, [
      ["BlobStore.put", "put"],
      ["PublicBlobStore.put", "put"],
      ["BlobStore.get", "get"],
      ["BlobStore.get", "get"],
      ["BlobStore.delete", "del"],
    ]);
  }),
);

for (const { answered, code } of [
  { answered: "forbidden", code: "access_denied" },
  { answered: "rate_limited", code: "rate_limited" },
  { answered: "service_unavailable", code: "unavailable" },
  { answered: "bad_request", code: "other" },
]) {
  it.effect(`a put the store refuses as ${answered} counts one ${code} error`, () =>
    Effect.gen(function* () {
      const agent = yield* mockedNetwork;
      agent
        .get(API)
        .intercept({ path: () => true, method: "PUT" })
        .reply(400, { error: { code: answered, message: `${OBJECT_URL}?token=${TOKEN}` } });

      const { metrics, spans } = yield* measured(
        through((store) => store.put(PATHNAME, BYTES, "text/plain")),
      );

      assert.deepEqual(metrics, [duration("put"), error("put", code)]);
      assert.deepEqual(spans, [["BlobStore.put", "put"]]);
    }),
  );
}

it.effect("a put given up at its deadline counts as interrupted after the whole wait", () =>
  Effect.gen(function* () {
    const agent = yield* mockedNetwork;
    agent
      .get(API)
      .intercept({ path: () => true, method: "PUT" })
      .reply(200, STORED)
      .delay(60_000);

    const sending = yield* Effect.forkChild(
      measured(
        through((store) =>
          store.put(PATHNAME, BYTES, "text/plain").pipe(Effect.timeout("20 seconds")),
        ),
      ),
    );

    yield* TestClock.adjust("20 seconds");
    const { metrics } = yield* Fiber.join(sending);

    assert.deepEqual(metrics, [duration("put", 20_000), error("put", "interrupted")]);
  }),
);

it.effect("a store with no configuration counts each refused operation", () =>
  Effect.gen(function* () {
    const { metrics } = yield* measured(
      through((store) => store.get(PATHNAME)),
      environment({}),
    );

    assert.deepEqual(metrics, [duration("get"), error("get", "unconfigured")]);
  }),
);
