import { createHmac } from "node:crypto";
import {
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

const SIGNED = {
  [FEEDBACK_MEMBER_HEADER.ID]: MEMBER,
  [FEEDBACK_MEMBER_HEADER.SIGNATURE]: createHmac("sha256", "test")
    .update(`${FEEDBACK_MEMBER_SIGNATURE_PURPOSE}\n${MEMBER}`)
    .digest("hex"),
};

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
