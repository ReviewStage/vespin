import { Viewer, type WireValue } from "@repo/wire";
import { Context, Effect } from "effect";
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
  readonly viewer: Viewer;
}

it("hands each delivery on with the System viewer that names its job", async () => {
  vi.stubEnv("VERCEL_OIDC_TOKEN", UNEXPIRED_TOKEN);
  vi.stubEnv("VERCEL_REGION", "iad1");
  vi.stubEnv("VERCEL_DEPLOYMENT_ID", "dpl_test");
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 204 })));
  const heard: Heard[] = [];

  const consumer = queueConsumer(Context.empty(), "test-queue", (message, count, viewer) =>
    Effect.sync(() => {
      heard.push({ message, count, viewer });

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
    { message: "hello", count: 2, viewer: Viewer.cases.System.make({ job: "test-queue" }) },
  ]);
});
