import { ORPCError } from "@orpc/client";
import {
  PRODUCT_COMPRESS_OUTCOME,
  PRODUCT_EVENT,
  PRODUCT_SEND_OUTCOME,
  type ProductEvent,
  productEventFromWire,
} from "@repo/features/analytics";
import { ATTACHMENT_REFUSAL_REASON } from "@repo/features/attachment-bounds";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { ACT_KIND } from "@repo/host/acts";
import { sentryMetricsOver, sentryTelemetry } from "@repo/host/sentry-telemetry";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attachmentTelemetryOver } from "./attachment-telemetry.js";

const SECRET = "s3cr3t";
const NAME = `${SECRET}-passport.jpg`;
const URI = `file:///private/var/mobile/${SECRET}/ImageManipulator/1.jpg`;
const SIGNED_URL = `https://storage.example.com/up?X-Amz-Signature=${SECRET}`;
const DATA = btoa(SECRET.repeat(4));

const PICTURE = { name: NAME, mediaType: "image/jpeg", data: DATA, uri: URI, upload: SECRET };

const UNANSWERED = {
  failure: "unanswered",
  cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: "network", reason: SIGNED_URL },
};

let captured: ProductEvent[] = [];
let measured: unknown[][] = [];
let online = true;

function telemetry() {
  return attachmentTelemetryOver({
    capture: (event) => captured.push(event),
    metrics: sentryTelemetry(sentryMetricsOver((...metric) => measured.push(metric))),
    connected: () => online,
    build: { app_build: "412" },
  });
}

beforeEach(() => {
  captured = [];
  measured = [];
  online = true;
  vi.spyOn(performance, "now").mockReturnValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();

  for (const event of captured) expect(productEventFromWire({ ...event })).toEqual(event);
  const told = JSON.stringify([captured, measured]);

  for (const secret of [SECRET, DATA, NAME, "file:", "https:", "image/jpeg", "message-key"]) {
    expect(told).not.toContain(secret);
  }
});

function sender(answers: readonly (() => Promise<object>)[]) {
  const call = vi.fn();

  for (const answer of answers) call.mockImplementationOnce(answer);
  const link = telemetry().watchUploads({ call });

  return <Input>(input: Input, kind: string = ACT_KIND.AGENTS_MESSAGE) =>
    link.call([kind], input, { context: {} });
}

const uploads = () => captured.map(({ properties }) => properties);

it("times a compression and hands back what it made", async () => {
  vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(640);
  const encoded = { data: DATA, uri: URI };

  expect(await telemetry().compressing(async () => encoded)).toBe(encoded);
  expect(captured).toMatchObject([
    {
      name: PRODUCT_EVENT.ATTACHMENT_COMPRESS,
      properties: {
        compress_outcome: PRODUCT_COMPRESS_OUTCOME.DONE,
        compress_ms: 500,
        size_bucket: "under_3mb",
        app_build: "412",
      },
    },
  ]);
  expect(measured).toEqual([
    [
      "distribution",
      "attachment.compress_duration",
      500,
      { unit: "millisecond", attributes: { outcome: "done" } },
    ],
  ]);
});

it("counts a compression that failed and throws the same error", async () => {
  const cause = new Error(`Could not open ${URI}`);

  await expect(telemetry().compressing(() => Promise.reject(cause))).rejects.toBe(cause);
  expect(uploads()).toEqual([
    { compress_outcome: PRODUCT_COMPRESS_OUTCOME.FAILED, compress_ms: 0, app_build: "412" },
  ]);
});

it("counts each refusal by its reason", () => {
  const { refused } = telemetry();

  for (const reason of Object.values(ATTACHMENT_REFUSAL_REASON)) refused(reason);

  expect(uploads().map((each) => each.refusal_reason)).toEqual([
    "too_large",
    "unreadable",
    "full",
    "too_much",
  ]);
  expect(measured).toHaveLength(4);
});

it.each(["clientKey", "idempotencyKey", "id"])(
  "counts a send's failure, then its retry under the same %s",
  async (key) => {
    const landed = { agent: {} };
    const send = sender([async () => UNANSWERED, async () => landed, async () => landed]);
    const input = { text: SECRET, [key]: "message-key", attachments: [PICTURE] };

    expect(await send(input)).toBe(UNANSWERED);
    expect(await send(input)).toBe(landed);
    await send(input);

    expect(uploads()).toMatchObject([
      { upload_outcome: PRODUCT_SEND_OUTCOME.NETWORK, retry_count: 0, kind: "image" },
      { upload_outcome: PRODUCT_SEND_OUTCOME.OK, retry_count: 1, size_bucket: "under_3mb" },
      { upload_outcome: PRODUCT_SEND_OUTCOME.OK, retry_count: 0 },
    ]);
  },
);

it("passes a thrown error through and tells a refusal from a lost answer", async () => {
  const refusal = new ORPCError("REFUSED", { message: `${NAME} was refused` });
  const lost = new Error(`fetch failed: ${SIGNED_URL}`);
  const send = sender([() => Promise.reject(refusal), () => Promise.reject(lost)]);

  await expect(send({ attachments: [PICTURE] })).rejects.toBe(refusal);
  await expect(send({ attachments: [PICTURE] })).rejects.toBe(lost);
  expect(uploads().map((each) => each.upload_outcome)).toEqual([
    PRODUCT_SEND_OUTCOME.REFUSED,
    PRODUCT_SEND_OUTCOME.NETWORK,
  ]);
});

it("counts a send kept offline at once, and a comment by its answer", async () => {
  online = false;
  const send = sender([() => new Promise(() => undefined), async () => UNANSWERED]);

  void send({ change: { id: "message-key", attachments: [PICTURE] } }, ACT_KIND.AGENTS_QUEUE);
  expect(uploads().map((each) => each.upload_outcome)).toEqual([
    PRODUCT_SEND_OUTCOME.OFFLINE_QUEUED,
  ]);

  await send({ start: { attachments: [PICTURE] } }, ACT_KIND.TASKS_COMMENT_START);
  expect(uploads()[1]?.upload_outcome).toBe(PRODUCT_SEND_OUTCOME.NETWORK);
});

it("names no kind for a mixed send, and counts nothing for one with no files", async () => {
  const send = sender([async () => ({}), async () => ({}), async () => ({})]);

  await send({ attachments: [PICTURE, { ...PICTURE, mediaType: "application/pdf" }] });
  await send({ text: SECRET, attachments: [] });
  await send(undefined);

  expect(uploads()).toHaveLength(1);
  expect(uploads()[0]).not.toHaveProperty("kind");
});
