import { Database } from "@repo/database/core/query";
import { noDatabase } from "@repo/database/testing/no-database";
import type { WireValue } from "@repo/wire";
import { Cause, Context, Duration, Effect, ErrorReporter } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "./queue-consumer.js";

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

const delivery = () =>
  new Request("https://app.test/queue", {
    method: "POST",
    headers: {
      "ce-type": "com.vercel.queue.v2beta",
      "ce-vqsqueuename": "test-queue",
      "ce-vqsconsumergroup": "default",
      "ce-vqsmessageid": "message-1",
      "ce-vqsreceipthandle": "receipt-1",
      "ce-vqsdeliverycount": "2",
      "ce-vqscreatedat": "2026-12-24T00:00:00.000Z",
      "content-type": "application/json",
    },
    body: JSON.stringify("hello"),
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

  const consumer = queueConsumer(services, "test-queue", (message, count) =>
    Effect.map(Database, (db) => {
      heard.push({ message, count, db });

      return QUEUE_ACKNOWLEDGED;
    }),
  );

  const response = await consumer(delivery());

  expect(response.status).toBe(200);
  expect(heard).toEqual([
    { message: "hello", count: 2, db: expect.objectContaining({ job: "test-queue" }) },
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
    queueConsumer(services, "test-queue", () => consumed)(delivery());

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
    "test-queue",
    () => Effect.fail("refused"),
    (deliveryCount) => Duration.minutes(deliveryCount),
  );

  await consumer(delivery());

  expect(asked).toContainEqual({ visibilityTimeoutSeconds: 120 });
});
