import { createHmac } from "node:crypto";
import {
  agentFeedbackName,
  FEEDBACK_IMAGE_TYPE,
  FEEDBACK_KIND,
  FEEDBACK_MEMBER_HEADER,
  FEEDBACK_MEMBER_SIGNATURE_PURPOSE,
  type FeedbackSubmission,
} from "@repo/features/feedback";
import { sentryLogger } from "@repo/service/observability/sentry";
import { sentMetrics } from "@repo/service/testing/sent-metrics";
import { recordingSentry } from "@repo/service/testing/sentry-transport";
import { Layer, Logger, ManagedRuntime } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import feedback, { feedbackRoute } from "../server/routes/feedback.js";

const DEADLINE_MS = 15_000;

const PNG_BASE64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");

function submit(images: readonly { name: string; mediaType: string; base64: string }[] = []) {
  return feedback.fetch(
    new Request("https://app.test/api/feedback", {
      method: "POST",
      body: JSON.stringify({ kind: FEEDBACK_KIND.FEEDBACK, message: "Hello", images }),
    }),
  );
}

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.stubEnv("FEEDBACK_TO", "to@app.test");
  vi.stubEnv("FEEDBACK_FROM", "from@app.test");
  vi.stubEnv("POSTHOG_PROJECT_API_KEY", "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("answers 502 once the mail service has not answered by its deadline", async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);

    return controller.signal;
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      }),
  );

  const answered = vi.fn();
  void submit().then((response) => answered(response.status));

  await vi.advanceTimersByTimeAsync(DEADLINE_MS);
  expect(answered).toHaveBeenCalledWith(502);
});

it("mails an image whose bytes match its type and refuses one whose bytes do not", async () => {
  const mail = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"));

  const image = { name: "shot", mediaType: FEEDBACK_IMAGE_TYPE.PNG, base64: PNG_BASE64 };

  expect((await submit([{ ...image, mediaType: FEEDBACK_IMAGE_TYPE.JPEG }])).status).toBe(400);
  expect(mail).not.toHaveBeenCalled();

  expect((await submit([image])).status).toBe(200);
  expect(JSON.parse(String(mail.mock.calls[0]?.[1]?.body))).toMatchObject({
    to: ["to@app.test"],
    attachments: [{ filename: "screenshot-1.png", content: PNG_BASE64 }],
  });
});

async function forwarded(fields: Partial<FeedbackSubmission>, headers: Record<string, string>) {
  vi.stubEnv("POSTHOG_PROJECT_API_KEY", "phc_test");
  const sent = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"));

  const response = await feedback.fetch(
    new Request("https://app.test/api/feedback", {
      method: "POST",
      headers: { "x-real-ip": crypto.randomUUID(), ...headers },
      body: JSON.stringify({
        kind: FEEDBACK_KIND.FEEDBACK,
        message: "Hello",
        images: [],
        ...fields,
      }),
    }),
  );

  const [mail, survey] = sent.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));

  return { status: response.status, mail, survey };
}

const MEMBER = "ada";
const REPLY_TO = "ada.o'neil+vespin@mail.company.xn--fiqs8s";

function signedBy(key: string) {
  return {
    [FEEDBACK_MEMBER_HEADER.ID]: MEMBER,
    [FEEDBACK_MEMBER_HEADER.SIGNATURE]: createHmac("sha256", key)
      .update(`${FEEDBACK_MEMBER_SIGNATURE_PURPOSE}\n${MEMBER}`)
      .digest("hex"),
  };
}

const SIGNED = signedBy("test");

it.each([
  { note: "an unsigned", email: "ada@vespin.local", headers: {}, without: undefined },
  { note: "a member's signed", email: "ada@mail.com", headers: SIGNED, without: ["ada@mail.com"] },
])("answers $note note at its replyTo and still names its account", async (sender) => {
  const account = { name: "Ada", email: sender.email };
  const without = await forwarded(account, sender.headers);
  expect(without.mail.reply_to).toEqual(sender.without);
  expect(without.mail.text).not.toContain("Reply to:");
  expect(without.survey.properties.feedback_reply_to).toBeNull();
  vi.restoreAllMocks();

  const given = await forwarded({ ...account, replyTo: REPLY_TO }, sender.headers);
  expect(given.mail.reply_to).toEqual([REPLY_TO]);
  expect(given.mail.subject).toBe(without.mail.subject);
  expect(given.mail.text).toContain(
    `From: Ada — ${sender.email}\nReply to: ${REPLY_TO} (unverified)\n`,
  );
  expect(given.survey.properties).toMatchObject({
    feedback_email: sender.email,
    feedback_reply_to: REPLY_TO,
  });
});

it.each([
  "",
  "not an address",
  "ada@vespin.local",
  "ada..b@mail.com",
  "ada@-company.com",
  "ada\u0000@mail.com",
  "ada@mail.com\nBcc: eve@mail.com",
])("refuses the replyTo %j", async (replyTo) => {
  const { status, mail } = await forwarded({ replyTo }, {});

  expect(status).toBe(400);
  expect(mail).toBeUndefined();
});

const ADA = { name: "Ada", email: "ada@mail.com" };
const AGENT = { name: agentFeedbackName("Ada", "MCP"), email: "ada@mail.com" };
const NAMELESS_AGENT = { name: agentFeedbackName("", "MCP"), email: "ada@mail.com" };
const LOCAL_ACCOUNT = { name: "Ada", email: "ada@vespin.local" };

it.each([
  { from: "a signed agent", fields: AGENT, headers: SIGNED, source: "vespin.dev", by: "an agent" },
  {
    from: "an agent signed with another key",
    fields: AGENT,
    headers: signedBy("another"),
    source: "self-hosted",
    by: "an agent",
  },
  { from: "an unsigned agent", fields: AGENT, headers: {}, source: "self-hosted", by: "an agent" },
  {
    from: "an unsigned agent whose account has no name",
    fields: NAMELESS_AGENT,
    headers: {},
    source: "self-hosted",
    by: "an agent",
  },
  {
    from: "a panel whose account cannot receive mail",
    fields: LOCAL_ACCOUNT,
    headers: {},
    source: "self-hosted",
    by: "the panel",
  },
  { from: "any other panel", fields: ADA, headers: {}, source: "unverified", by: "the panel" },
])("names the source of feedback from $from as $source", async (sent) => {
  const { mail, survey } = await forwarded(sent.fields, sent.headers);

  expect(mail.text.endsWith(`\nSource: ${sent.source}\nSent from ${sent.by}.`)).toBe(true);
  expect(mail.subject.startsWith("[self-hosted] ")).toBe(sent.source === "self-hosted");
  expect(survey.properties.feedback_source).toBe(sent.source);
});

it("counts a sender past the limit as a feedback rejection, and sends nothing of the sender", async () => {
  const address = "203.0.113.9";
  const sentry = recordingSentry();
  const telemetry = ManagedRuntime.make(Layer.merge(sentry.layer, Logger.layer([sentryLogger])));
  const route = feedbackRoute(telemetry);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"));

  const statuses: number[] = [];

  for (let sent = 0; sent < 7; sent += 1) {
    const response = await route.fetch(
      new Request("https://app.test/api/feedback", {
        method: "POST",
        headers: { "x-real-ip": address },
        body: JSON.stringify({
          kind: FEEDBACK_KIND.FEEDBACK,
          message: "private words",
          email: "ada@mail.com",
          images: [],
        }),
      }),
    );

    statuses.push(response.status);
  }

  await telemetry.dispose();

  expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 429]);
  expect(
    sentMetrics(sentry).map(({ name, value, attributes }) => [
      name,
      value,
      attributes.scope?.value,
    ]),
  ).toEqual([["app.rate_limit.rejected", 1, "feedback"]]);

  const sent = JSON.stringify(sentry.sent);
  expect(sent).toContain("rate limit rejected");

  for (const held of [address, "ada@mail.com", "private words"]) expect(sent).not.toContain(held);
});

const unreachable = () => Promise.reject(new Error("private words of ada@mail.com"));

const refusing = (status: number) => () =>
  Promise.resolve(new Response("private words of ada@mail.com", { status }));

const accepting = () => Promise.resolve(new Response("{}"));

it.each([
  {
    reason: "mail_unreachable",
    mail: unreachable,
    survey: accepting,
    answer: 502,
    logged: {},
  },
  {
    reason: "mail_refused",
    mail: refusing(422),
    survey: accepting,
    answer: 502,
    logged: { status: 422 },
  },
  {
    reason: "survey_unreachable",
    mail: accepting,
    survey: unreachable,
    answer: 200,
    logged: {},
  },
  {
    reason: "survey_refused",
    mail: accepting,
    survey: refusing(503),
    answer: 200,
    logged: { status: 503 },
  },
])("logs $reason as one JSON line that holds nothing of the sender", async (failure) => {
  vi.stubEnv("RESEND_API_KEY", "re_private_key");
  vi.stubEnv("POSTHOG_PROJECT_API_KEY", "phc_private_key");
  const printed = vi.spyOn(console, "log").mockImplementation(() => {});
  const unstructured = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation((url) =>
    String(url).includes("resend.com") ? failure.mail() : failure.survey(),
  );

  const address = "203.0.113.20";

  const response = await feedback.fetch(
    new Request("https://app.test/api/feedback", {
      method: "POST",
      headers: { "x-real-ip": address },
      body: JSON.stringify({
        kind: FEEDBACK_KIND.FEEDBACK,
        message: "private words",
        name: "Ada",
        email: "ada@mail.com",
        images: [],
      }),
    }),
  );

  expect(response.status).toBe(failure.answer);
  expect(unstructured).not.toHaveBeenCalled();
  expect(printed).toHaveBeenCalledTimes(1);

  const line = String(printed.mock.calls[0]?.[0]);
  expect(line).not.toContain("\n");

  const entry = JSON.parse(line);
  expect(entry).toMatchObject({ level: "ERROR", message: "feedback was not forwarded" });
  expect(entry.annotations).toEqual({ reason: failure.reason, ...failure.logged });

  for (const held of [
    address,
    "Ada",
    "ada@mail.com",
    "private words",
    "to@app.test",
    "from@app.test",
    "re_private_key",
    "phc_private_key",
  ]) {
    expect(line).not.toContain(held);
  }
});
