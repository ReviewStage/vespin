import { FEEDBACK_IMAGE_TYPE, FEEDBACK_KIND } from "@repo/features/feedback";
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
