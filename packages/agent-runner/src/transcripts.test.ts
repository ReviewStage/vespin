import { Redacted } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { transcriptStore } from "./transcripts.js";

const SDK_APPEND_TIMEOUT_MS = 60_000;
const DEADLINE_MS = 90_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms);

    return controller.signal;
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("fails an append the store never answers at its deadline, after the SDK's own unretried timeout", async () => {
  const store = transcriptStore("https://app.test/transcripts", Redacted.make("bearer"), {});
  const failed = vi.fn();
  store.append({ projectKey: "p", sessionId: "s" }, []).catch(failed);

  await vi.advanceTimersByTimeAsync(SDK_APPEND_TIMEOUT_MS);
  expect(failed).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(DEADLINE_MS - SDK_APPEND_TIMEOUT_MS);
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: "TimeoutError" }));
});

it("loads a transcript whose first read the service answered 503", async () => {
  const entry = { type: "user", uuid: "u" };
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ entries: [entry], next: null }));
  const store = transcriptStore("https://app.test/transcripts", Redacted.make("bearer"), {});
  const loaded = store.load({ projectKey: "p", sessionId: "s" });

  await vi.advanceTimersByTimeAsync(DEADLINE_MS);
  expect(await loaded).toEqual([entry]);
});

it.each([
  { status: 401, tries: 1 },
  { status: 503, tries: 5 },
])("fails a load the service keeps answering $status after $tries tries", async (refusal) => {
  const { status, tries } = refusal;
  vi.mocked(fetch).mockImplementation(async () => new Response(null, { status }));
  const store = transcriptStore("https://app.test/transcripts", Redacted.make("bearer"), {});
  const failed = vi.fn();
  store.load({ projectKey: "p", sessionId: "s" }).catch(failed);

  await vi.advanceTimersByTimeAsync(DEADLINE_MS);
  expect(failed).toHaveBeenCalledWith(
    expect.objectContaining({ message: `The transcript store answered ${status}` }),
  );
  expect(fetch).toHaveBeenCalledTimes(tries);
});
