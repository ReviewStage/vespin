import { Database } from "@repo/database/core/query";
import { noDatabase } from "@repo/database/testing/no-database";
import type { WireValue } from "@repo/wire";
import { Cause, Context, Duration, Effect, ErrorReporter } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { sentMetrics } from "../testing/sent-metrics.js";
import { ownAttributes } from "../testing/sent-telemetry.js";
import { type RecordingSentry, recordingSentry, sentOfType } from "../testing/sentry-transport.js";
import {
  QUEUE_ACKNOWLEDGED,
  QUEUE_UNDECODABLE,
  type QueueAnswer,
  queueConsumer,
} from "./queue-consumer.js";

const UNEXPIRED_TOKEN = ["{}", JSON.stringify({ exp: 4_102_444_800 }), "synthetic"]
  .map((part) => Buffer.from(part).toString("base64url"))
  .join(".");

beforeEach(() => {
  vi.stubEnv("VERCEL_OIDC_TOKEN", UNEXPIRED_TOKEN);
  vi.stubEnv("VERCEL_REGION", "iad1");
  vi.stubEnv("VERCEL_DEPLOYMENT_ID", "dpl_test");
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 204 })));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const delivery = ({ count = 2, body = "hello" } = {}) =>
  new Request("https://app.test/queue", {
    method: "POST",
    headers: {
      "ce-type": "com.vercel.queue.v2beta",
      "ce-vqsqueuename": "agent-turns",
      "ce-vqsconsumergroup": "default",
      "ce-vqsmessageid": "message-1",
      "ce-vqsreceipthandle": "receipt-1",
      "ce-vqsdeliverycount": String(count),
      "ce-vqscreatedat": "2026-12-24T00:00:00.000Z",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

const withoutDatabase = () =>
  Effect.runPromise(Effect.context<Database>().pipe(Effect.provide(noDatabase)));

interface Heard {
  readonly message: WireValue;
  readonly count: number;
  readonly db: unknown;
}

it("hands each delivery on with the system handle that names its job", async () => {
  const heard: Heard[] = [];

  const services = await withoutDatabase();

  const consumer = queueConsumer(services, "agent-turns", (message, count) =>
    Effect.map(Database, (db) => {
      heard.push({ message, count, db });

      return QUEUE_ACKNOWLEDGED;
    }),
  );

  const response = await consumer(delivery());

  expect(response.status).toBe(200);
  expect(heard).toEqual([
    { message: "hello", count: 2, db: expect.objectContaining({ job: "agent-turns" }) },
  ]);
});

it("reports a consumer's defect once, and an expected failure not at all", async () => {
  const defect = new TypeError("a defect");
  const reported: unknown[] = [];
  const recorder = ErrorReporter.make(({ cause }) => reported.push(Cause.squash(cause)));

  const services = Context.add(
    await withoutDatabase(),
    ErrorReporter.CurrentErrorReporters,
    new Set([recorder]),
  );

  const delivered = (consumed: Effect.Effect<never, string>) =>
    queueConsumer(services, "agent-turns", () => consumed)(delivery());

  const failed = await delivered(Effect.fail("refused"));
  expect(failed.status).toBe(HOSTED_HTTP_STATUS.INTERNAL_ERROR);
  expect(reported).toEqual([]);

  const died = await delivered(Effect.die(defect));
  expect(died.status).toBe(HOSTED_HTTP_STATUS.INTERNAL_ERROR);
  expect(reported).toEqual([defect]);
});

it("asks for a failed delivery again after the wait its count earns", async () => {
  const asked: unknown[] = [];

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);

    if (request.method === "PATCH") asked.push(await request.json());

    return new Response(null, { status: 204 });
  });

  const consumer = queueConsumer(
    await withoutDatabase(),
    "agent-turns",
    () => Effect.fail("refused"),
    (deliveryCount) => Duration.minutes(deliveryCount),
  );

  await consumer(delivery());

  expect(asked).toContainEqual({ visibilityTimeoutSeconds: 120 });
});

const PAYLOAD = "synthetic-member-words";

const queueMetrics = (sentry: RecordingSentry) =>
  sentMetrics(sentry).flatMap(({ name, unit, attributes }) =>
    name.startsWith("app.queue.")
      ? [
          {
            name,
            unit,
            attributes: ownAttributes(attributes),
          },
        ]
      : [],
  );

const queue = "agent-turns";
const TIMED = { name: "app.queue.delivery_ms", unit: "millisecond", attributes: { queue } };
const RETRIED = { name: "app.queue.retries", attributes: { queue } };

const DROPPED = {
  name: "app.queue.dropped",
  attributes: { queue, reason: "undecodable" },
};

const MEASURED: readonly {
  readonly what: string;
  readonly count: number;
  readonly consumed: Effect.Effect<QueueAnswer, Error>;
  readonly metrics: readonly object[];
}[] = [
  {
    what: "a first delivery",
    count: 1,
    consumed: Effect.succeed(QUEUE_ACKNOWLEDGED),
    metrics: [TIMED],
  },
  {
    what: "a failed redelivery",
    count: 2,
    consumed: Effect.fail(new Error(`could not read ${PAYLOAD}`)),
    metrics: [RETRIED, TIMED],
  },
  {
    what: "an undecodable message",
    count: 1,
    consumed: Effect.succeed(QUEUE_UNDECODABLE),
    metrics: [DROPPED, TIMED],
  },
];

it.each(MEASURED)("measures $what by its queue alone", async ({ count, consumed, metrics }) => {
  const sentry = recordingSentry();
  const database = await withoutDatabase();

  await Effect.gen(function* () {
    const services = Context.merge(database, yield* Effect.context<never>());
    const consumer = queueConsumer(services, queue, () => consumed);
    yield* Effect.promise(() => consumer(delivery({ count, body: PAYLOAD })));
  }).pipe(Effect.provide(sentry.layer), Effect.runPromise);

  expect(queueMetrics(sentry)).toEqual(metrics);

  const spans = sentOfType(sentry.sent, "span").flatMap(({ text }) => JSON.parse(text).items);
  expect(spans).toEqual([
    expect.objectContaining({
      name: "web/queueDelivery/agent-turns",
      attributes: expect.objectContaining({ queue: { type: "string", value: queue } }),
    }),
  ]);
  expect(JSON.stringify(sentry.sent)).not.toContain(PAYLOAD);
});
