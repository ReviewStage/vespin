import { createHmac } from "node:crypto";
import {
  agentFeedbackName,
  FEEDBACK_IMAGE_TYPE,
  FEEDBACK_KIND,
  FEEDBACK_MEMBER_HEADER,
  FEEDBACK_MEMBER_SIGNATURE_PURPOSE,
  type FeedbackSubmission,
} from "@repo/features/feedback";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import feedback from "../server/routes/feedback.js";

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
  vi.spyOn(console, "error").mockImplementation(() => {});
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

const SURVEY_KEY = "phc_test";

function signedBy(key: string, member: string) {
  return {
    [FEEDBACK_MEMBER_HEADER.ID]: member,
    [FEEDBACK_MEMBER_HEADER.SIGNATURE]: createHmac("sha256", key)
      .update(`${FEEDBACK_MEMBER_SIGNATURE_PURPOSE}\n${member}`)
      .digest("hex"),
  };
}

async function forwarded(fields: Partial<FeedbackSubmission>, headers: Record<string, string>) {
  vi.stubEnv("POSTHOG_PROJECT_API_KEY", SURVEY_KEY);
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

const AGENT = agentFeedbackName("Ada", "MCP");
const REPLY_TO = "ada@company.com";

it.each([
  {
    from: "an agent whose signature verifies",
    fields: { name: AGENT, email: "ada@mail.com" },
    headers: signedBy("test", "ada"),
    source: "vespin.dev",
  },
  {
    from: "an agent signed with another instance's key",
    fields: { name: AGENT, email: "ada@mail.com" },
    headers: signedBy("another", "ada"),
    source: "self-hosted",
  },
  {
    from: "an unsigned agent",
    fields: { name: AGENT, email: "ada@mail.com" },
    headers: {},
    source: "self-hosted",
  },
  {
    from: "a panel whose account cannot receive mail",
    fields: { name: "Ada", email: "ada@vespin.local" },
    headers: {},
    source: "self-hosted",
  },
  {
    from: "any other panel",
    fields: { name: "Ada", email: "ada@mail.com" },
    headers: {},
    source: "unverified",
  },
])("names $source as the source of feedback from $from", async ({ fields, headers, source }) => {
  const { mail, survey } = await forwarded(fields, headers);

  const sentBy = fields.name === AGENT ? "an agent" : "the panel";
  expect(mail.text.endsWith(`\nSource: ${source}\nSent from ${sentBy}.`)).toBe(true);
  expect(mail.subject.startsWith("[self-hosted] ")).toBe(source === "self-hosted");
  expect(survey.properties.feedback_source).toBe(source);
});

it("answers to replyTo while the account named and the source stay as they were", async () => {
  const account = { name: AGENT, email: "ada@vespin.local" };
  const without = await forwarded(account, {});
  expect(without.mail).not.toHaveProperty("reply_to");
  expect(without.survey.properties.feedback_reply_to).toBeNull();
  vi.restoreAllMocks();

  const given = await forwarded({ ...account, replyTo: REPLY_TO }, {});
  expect(given.mail.reply_to).toEqual([REPLY_TO]);
  expect(given.mail.subject).toBe(without.mail.subject);
  expect(given.mail.text).toContain(
    `From: ${AGENT} — ada@vespin.local\nReply to: ${REPLY_TO} (unverified)\nSource: self-hosted\n`,
  );
  expect(given.survey.properties).toMatchObject({
    feedback_email: "ada@vespin.local",
    feedback_reply_to: REPLY_TO,
    feedback_source: "self-hosted",
  });
});

it.each(["", "not an address", "ada@vespin.local", "ada@mail.com\nBcc: eve@mail.com"])(
  "refuses the replyTo %j",
  async (replyTo) => {
    const { status, mail } = await forwarded({ replyTo }, {});

    expect(status).toBe(400);
    expect(mail).toBeUndefined();
  },
);
