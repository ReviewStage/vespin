import { gunzipSync } from "node:zlib";
import type { SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import { Effect, Redacted } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RUNNER_TRANSCRIPTS, type RunnerTranscriptCall } from "./protocol.js";
import { subagentsReadOnceListed, transcriptStore, turnFilesKept } from "./transcripts.js";

const SDK_APPEND_TIMEOUT_MS = 60_000;
const SDK_LOAD_TIMEOUT_MS = 60_000;
const DEADLINE_MS = 90_000;
const IN_CLOUD = { inCloud: true };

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
  const store = transcriptStore(
    "https://app.test/transcripts",
    Redacted.make("bearer"),
    {},
    IN_CLOUD,
  );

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
    .mockResolvedValueOnce(Response.json({ url: null }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ entries: [entry], next: null }));

  const store = transcriptStore(
    "https://app.test/transcripts",
    Redacted.make("bearer"),
    {},
    IN_CLOUD,
  );

  const loaded = store.load({ projectKey: "p", sessionId: "s" });

  await vi.advanceTimersByTimeAsync(DEADLINE_MS);
  expect(await loaded).toEqual([entry]);
});

it.each([
  { status: 401, tries: 1 },
  { status: 503, tries: 5 },
])(
  "fails a load the service keeps answering $status after $tries tries of its entries",
  async (refusal) => {
    const { status, tries } = refusal;
    vi.mocked(fetch).mockImplementation(async () => new Response(null, { status }));

    const store = transcriptStore(
      "https://app.test/transcripts",
      Redacted.make("bearer"),
      {},
      IN_CLOUD,
    );

    const failed = vi.fn();
    store.load({ projectKey: "p", sessionId: "s" }).catch(failed);

    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    expect(failed).toHaveBeenCalledWith(
      expect.objectContaining({ message: `The transcript store answered ${status}` }),
    );
    expect(fetch).toHaveBeenCalledTimes(1 + tries);
  },
);

it("loads from the service's entries within the SDK's timeout where a file's download stalls partway", async () => {
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (url === FILE_URL) {
      const stalled = new ReadableStream({
        start: (body) => {
          body.enqueue(new Uint8Array([0x1f, 0x8b]));
          init?.signal?.addEventListener("abort", () => body.error(init.signal?.reason));
        },
      });

      return new Response(stalled);
    }

    return String(init?.body).includes(RUNNER_TRANSCRIPTS.CALL.READ_FILE)
      ? Response.json({ url: FILE_URL })
      : Response.json({ entries: [said("a")], next: null });
  });
  const loaded = vi.fn();
  transcriptStore(SERVICE_URL, Redacted.make("bearer"), {}, IN_CLOUD).load(KEY).then(loaded);

  await vi.advanceTimersByTimeAsync(SDK_LOAD_TIMEOUT_MS / 2);
  expect(loaded).toHaveBeenCalledWith([said("a")]);
});

const SERVICE_URL = "https://app.test/transcripts";
const FILE_URL = "https://blob.test/session.jsonl.gz";
const KEY = { projectKey: "p", sessionId: "s" };

interface KeepingService {
  readonly entries: SessionStoreEntry[];
  readonly calls: string[];
  file?: Buffer;
  kept: boolean;
}

function keepingService() {
  const service: KeepingService = { entries: [], calls: [], kept: false };

  const answerOf = (call: RunnerTranscriptCall) => {
    service.calls.push(call.call);

    switch (call.call) {
      case RUNNER_TRANSCRIPTS.CALL.APPEND:
        // SAFETY: these tests append only entries that carry a type.
        service.entries.push(...call.entries.map((entry) => entry as SessionStoreEntry));
        service.kept = false;

        return {};
      case RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE:
        return { entries: service.entries, next: null };
      case RUNNER_TRANSCRIPTS.CALL.READ_FILE:
        return { url: service.kept ? FILE_URL : null };
      case RUNNER_TRANSCRIPTS.CALL.UPLOAD_FILE:
        return { upload: { fileId: "f", url: FILE_URL, headers: {} } };
      case RUNNER_TRANSCRIPTS.CALL.KEEP_FILE:
        service.kept = true;

        return { kept: true };
      case RUNNER_TRANSCRIPTS.CALL.HOLD_SANDBOX:
      case RUNNER_TRANSCRIPTS.CALL.LET_SANDBOX_GO:
        return {};
      default:
        throw new Error(`unexpected ${call.call}`);
    }
  };

  vi.useRealTimers();
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (url === SERVICE_URL) return Response.json(answerOf(JSON.parse(String(init?.body))));

    if (init?.method === "PUT") {
      service.file = Buffer.from(await new Response(init.body).arrayBuffer());

      return new Response(null);
    }

    return new Response(service.file === undefined ? null : new Uint8Array(service.file));
  });

  const open = (fromLatestCompaction = false, inCloud = true) =>
    transcriptStore(SERVICE_URL, Redacted.make("bearer"), {}, { inCloud, fromLatestCompaction });

  return { service, open };
}

const said = (uuid: string, text = uuid) => ({ type: "user", uuid, text });

it("keeps a session as one gzipped .jsonl that a later runner loads and adds to", async () => {
  const { service, open } = keepingService();
  const first = open();
  await first.append(KEY, [said("a", "one\u2028line"), said("b")]);
  await first.keepFiles();
  await first.append(KEY, [said("c")]);
  await first.keepFiles();

  const lines = service.entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
  expect(gunzipSync(service.file ?? "").toString("utf8")).toBe(lines);

  service.calls.length = 0;
  const second = open();
  expect(await second.load(KEY)).toEqual(service.entries);
  await second.append(KEY, [said("d")]);
  await second.keepFiles();

  expect(await open().load(KEY)).toEqual(
    ["a", "b", "c", "d"].map((uuid) => expect.objectContaining({ uuid })),
  );
  expect(service.calls).not.toContain(RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE);
});

it("loads from the service's entries where no file is kept or the kept one cannot be read", async () => {
  const { service, open } = keepingService();
  service.entries.push(said("a"));
  expect(await open().load(KEY)).toEqual([said("a")]);

  service.kept = true;
  service.file = Buffer.from("not gzip");
  expect(await open().load(KEY)).toEqual([said("a")]);
});

it("makes no file or sandbox call for a Mac's resume or its turn", async () => {
  const { service, open } = keepingService();
  service.entries.push(said("a"));
  const mac = open(false, false);
  const written = vi.fn();

  expect(await mac.load(KEY)).toEqual([said("a")]);
  await mac.append(KEY, [said("b")]);
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* turnFilesKept(mac);
        yield* turnFilesKept(mac, Effect.sync(written));
        yield* Effect.promise(() => vi.waitUntil(() => written.mock.calls.length === 1));
      }),
    ),
  );

  expect(service.calls).toEqual([
    RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE,
    RUNNER_TRANSCRIPTS.CALL.APPEND,
  ]);
});

it.each([
  { uploads: "are kept", failing: false },
  { uploads: "fail", failing: true },
])(
  "holds the sandbox before a turn's end is said, and lets it go once, after its files $uploads",
  async ({ failing }) => {
    const { service, open } = keepingService();
    const store = open();
    await store.append(KEY, [said("a")]);
    await store.append({ ...KEY, subpath: "subagents/agent-1" }, [said("b")]);
    const answering = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      failing && init?.method === "PUT"
        ? new Response(null, { status: 503 })
        : (answering?.(url, init) ?? new Response(null)),
    );
    service.calls.length = 0;

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* turnFilesKept(store);
          service.calls.push("end said");
          const letGo = () => service.calls.at(-1) === RUNNER_TRANSCRIPTS.CALL.LET_SANDBOX_GO;
          yield* Effect.promise(() => vi.waitUntil(letGo));
        }),
      ),
    );

    const { HOLD_SANDBOX, UPLOAD_FILE, KEEP_FILE, LET_SANDBOX_GO } = RUNNER_TRANSCRIPTS.CALL;
    const of = (call: string) => service.calls.filter((each) => each === call).length;
    expect(service.calls[0]).toBe(HOLD_SANDBOX);
    expect([HOLD_SANDBOX, UPLOAD_FILE, KEEP_FILE, LET_SANDBOX_GO].map(of)).toEqual([
      1,
      2,
      failing ? 0 : 2,
      1,
    ]);
    expect(service.calls.indexOf("end said")).toBeLessThan(service.calls.length - 1);
  },
);

it("holds no sandbox for a turn that wrote nothing", async () => {
  const { service, open } = keepingService();

  await Effect.runPromise(Effect.scoped(turnFilesKept(open())));
  expect(service.calls).not.toContain(RUNNER_TRANSCRIPTS.CALL.HOLD_SANDBOX);
});

it("loads the entries of a service that does not know of session files", async () => {
  const { service, open } = keepingService();
  service.entries.push(said("a"));
  const answering = vi.mocked(fetch).getMockImplementation();
  vi.mocked(fetch).mockImplementation(async (url, init) =>
    String(init?.body).includes(RUNNER_TRANSCRIPTS.CALL.READ_FILE)
      ? new Response(null, { status: 400 })
      : (answering?.(url, init) ?? new Response(null)),
  );

  expect(await open().load(KEY)).toEqual([said("a")]);
});

it("uploads a failed file again, and the files after it at once", async () => {
  const { service, open } = keepingService();
  const store = open();
  await store.append(KEY, [said("a")]);
  await store.append({ ...KEY, subpath: "subagents/agent-1" }, [said("b")]);
  const answering = vi.mocked(fetch).getMockImplementation();
  vi.mocked(fetch).mockImplementation(async (url, init) =>
    init?.method === "PUT"
      ? new Response(null, { status: 500 })
      : (answering?.(url, init) ?? new Response(null)),
  );
  await expect(store.keepFiles()).rejects.toThrow();
  expect(service.kept).toBe(false);
  expect(service.calls.filter((call) => call === RUNNER_TRANSCRIPTS.CALL.UPLOAD_FILE)).toHaveLength(
    2,
  );

  if (answering !== undefined) vi.mocked(fetch).mockImplementation(answering);
  await store.keepFiles();
  expect(service.kept).toBe(true);
});

it.each([
  { preserved: ["b"], loaded: ["title", "b", "compact", "c"] },
  { preserved: [], loaded: ["title", "compact", "c"] },
  { preserved: ["missing"], loaded: ["a", "title", "b", "compact", "c"] },
])("loads a kept file from its latest compaction, preserving $preserved", async (compaction) => {
  const { open } = keepingService();
  const store = open();
  await store.append(KEY, [
    said("a"),
    { type: "custom-title", text: "title" },
    said("b"),
    {
      type: "system",
      subtype: "compact_boundary",
      uuid: "compact",
      compactMetadata: { preservedMessages: { uuids: compaction.preserved } },
    },
    said("c"),
  ]);
  await store.keepFiles();

  const entries = await open(true).load(KEY);
  expect(entries?.map((entry) => entry.uuid ?? entry.text)).toEqual(compaction.loaded);
});

it("passes over a file it was reading when an entry was appended", async () => {
  const { service, open } = keepingService();
  const store = open();
  await store.append(KEY, [said("a")]);
  await store.keepFiles();

  const resumed = open();
  const answering = vi.mocked(fetch).getMockImplementation();
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (url === FILE_URL && init?.method === undefined) await resumed.append(KEY, [said("b")]);

    return answering?.(url, init) ?? new Response(null);
  });

  expect(await resumed.load(KEY)).toEqual([said("a"), said("b")]);
  await resumed.keepFiles();
  expect(gunzipSync(service.file ?? "").toString("utf8")).toBe(
    [said("a"), said("b")].map((entry) => `${JSON.stringify(entry)}\n`).join(""),
  );
});

const READ_MS = 300;

function serviceWithSubagents(count: number, refused?: string) {
  const subkeys = Array.from({ length: count }, (_, index) => `subagents/agent-${index}`);
  const loaded: string[] = [];
  let open = 0;
  let mostAtOnce = 0;

  vi.mocked(fetch).mockImplementation(async (_url, init) => {
    const { call, key } = JSON.parse(String(init?.body));

    if (call === RUNNER_TRANSCRIPTS.CALL.LIST_SUBKEYS) return Response.json({ subkeys });

    if (call === RUNNER_TRANSCRIPTS.CALL.READ_FILE) return Response.json({ url: null });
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
    transcriptStore("https://app.test/transcripts", Redacted.make("bearer"), {}, IN_CLOUD),
  );

  const resume = async () => {
    const restored: unknown[] = [];

    for (const subpath of await store.listSubkeys(KEY)) {
      restored.push(await store.load({ ...KEY, subpath }));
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
    transcriptStore("https://app.test/transcripts", Redacted.make("bearer"), {}, IN_CLOUD),
  );

  await store.listSubkeys(KEY);
  await vi.advanceTimersByTimeAsync(DEADLINE_MS);
  expect(service.loaded).toEqual(service.subkeys.slice(0, 7));

  await expect(store.load({ ...KEY, subpath: "subagents/agent-0" })).resolves.toHaveLength(1);
  await expect(store.load({ ...KEY, subpath: "subagents/agent-1" })).rejects.toThrow(
    "The transcript store answered 401",
  );
});
