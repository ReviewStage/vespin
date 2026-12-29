import { Redacted } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { subagentsReadOnceListed, transcriptStore } from "./transcripts.js";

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

const SESSION = { projectKey: "p", sessionId: "s" };
const READ_MS = 300;

function serviceWithSubagents(count: number, refused?: string) {
  const subkeys = Array.from({ length: count }, (_, index) => `subagents/agent-${index}`);
  const loaded: string[] = [];
  let open = 0;
  let mostAtOnce = 0;

  vi.mocked(fetch).mockImplementation(async (_url, init) => {
    const { call, key } = JSON.parse(String(init?.body));

    if (call === "listSubkeys") return Response.json({ subkeys });
    loaded.push(key.subpath);
    open += 1;
    mostAtOnce = Math.max(mostAtOnce, open);
    await new Promise((resolve) => setTimeout(resolve, READ_MS));
    open -= 1;

    return key.subpath === refused
      ? new Response(null, { status: 401 })
      : Response.json({ entries: [{ type: "user", uuid: key.subpath }], next: null });
  });

  return { subkeys, loaded, mostAtOnce: () => mostAtOnce };
}

it("reads a session's subagents 8 at once from when they are listed, each one time, since the SDK then asks for them one by one", async () => {
  const service = serviceWithSubagents(20);

  const store = subagentsReadOnceListed(
    transcriptStore("https://app.test/transcripts", Redacted.make("bearer"), {}),
  );

  const resume = async () => {
    const restored: unknown[] = [];

    for (const subpath of await store.listSubkeys(SESSION)) {
      restored.push(await store.load({ ...SESSION, subpath }));
    }

    return restored;
  };

  const restoring = resume();
  await vi.advanceTimersByTimeAsync(3 * READ_MS);

  expect(await restoring).toEqual(service.subkeys.map((uuid) => [{ type: "user", uuid }]));
  expect(service.loaded).toEqual(service.subkeys);
  expect(service.mostAtOnce()).toBe(8);
});

it("holds no more than 7 subagents nobody has asked for, and fails one refused early when it is asked for", async () => {
  const service = serviceWithSubagents(20, "subagents/agent-1");

  const store = subagentsReadOnceListed(
    transcriptStore("https://app.test/transcripts", Redacted.make("bearer"), {}),
  );

  await store.listSubkeys(SESSION);
  await vi.advanceTimersByTimeAsync(DEADLINE_MS);
  expect(service.loaded).toEqual(service.subkeys.slice(0, 7));

  await expect(store.load({ ...SESSION, subpath: "subagents/agent-0" })).resolves.toHaveLength(1);
  await expect(store.load({ ...SESSION, subpath: "subagents/agent-1" })).rejects.toThrow(
    "The transcript store answered 401",
  );
});
