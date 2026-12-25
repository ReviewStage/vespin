import { Database } from "@repo/database/core/query";
import { noDatabase } from "@repo/database/testing/no-database";
import type { WireValue } from "@repo/wire";
import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "./queue-consumer.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const UNEXPIRED_TOKEN = ["{}", JSON.stringify({ exp: 4_102_444_800 }), "synthetic"]
  .map((part) => Buffer.from(part).toString("base64url"))
  .join(".");

interface Heard {
  readonly message: WireValue;
  readonly count: number;
  readonly db: unknown;
}

it("hands each delivery on with the system handle that names its job", async () => {
  vi.stubEnv("VERCEL_OIDC_TOKEN", UNEXPIRED_TOKEN);
  vi.stubEnv("VERCEL_REGION", "iad1");
  vi.stubEnv("VERCEL_DEPLOYMENT_ID", "dpl_test");
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 204 })));
  const heard: Heard[] = [];

  const services = await Effect.runPromise(
    Effect.context<Database>().pipe(Effect.provide(noDatabase)),
  );

  const consumer = queueConsumer(services, "test-queue", (message, count) =>
    Effect.map(Database, (db) => {
      heard.push({ message, count, db });

      return QUEUE_ACKNOWLEDGED;
    }),
  );

  const response = await consumer(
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
    }),
  );

  expect(response.status).toBe(200);
  expect(heard).toEqual([
    { message: "hello", count: 2, db: expect.objectContaining({ job: "test-queue" }) },
  ]);
});
