import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../server/feedback.mjs";

const DEADLINE_MS = 15_000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("answers 502 once the mail service has not answered by its deadline", async () => {
  vi.useFakeTimers();
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.stubEnv("FEEDBACK_TO", "to@app.test");
  vi.stubEnv("FEEDBACK_FROM", "from@app.test");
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
  void POST(
    new Request("https://app.test/api/feedback", {
      method: "POST",
      body: JSON.stringify({ kind: "feedback", message: "Hello", images: [] }),
    }),
  ).then((response) => answered(response.status));

  await vi.advanceTimersByTimeAsync(DEADLINE_MS);
  expect(answered).toHaveBeenCalledWith(502);
});
