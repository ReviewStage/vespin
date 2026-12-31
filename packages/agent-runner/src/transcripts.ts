import type { SessionKey, SessionStore, SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import type { WireValue } from "@repo/wire";
import { Duration, Effect, Redacted, Schema, Semaphore } from "effect";
import {
  RUNNER_TRANSCRIPTS,
  type RunnerTranscriptCall,
  RunnerTranscriptFileSchema,
  RunnerTranscriptKeptSchema,
  RunnerTranscriptPageSchema,
  RunnerTranscriptSessionsSchema,
  RunnerTranscriptSubkeysSchema,
  RunnerTranscriptUploadSchema,
} from "./protocol.js";
import { SERVICE_BACKOFF, START_READ_RETRIES, transientStatus } from "./service-retry.js";
import { gzippedLines, readSessionFile } from "./session-file.js";

const TRANSCRIPT_TIMEOUT_MS = 90_000;

const FILE_READ_TIMEOUT_MS = 25_000;

const FILES_KEPT_WITHIN = Duration.seconds(90);

const SANDBOX_CALL_WITHIN = Duration.seconds(2);

const LISTED_SUBAGENTS_READ_AHEAD = 7;

const decodePage = Schema.decodeUnknownSync(RunnerTranscriptPageSchema);
const decodeSessions = Schema.decodeUnknownSync(RunnerTranscriptSessionsSchema);
const decodeSubkeys = Schema.decodeUnknownSync(RunnerTranscriptSubkeysSchema);
const decodeFile = Schema.decodeUnknownSync(RunnerTranscriptFileSchema);
const decodeUpload = Schema.decodeUnknownSync(RunnerTranscriptUploadSchema);
const decodeKept = Schema.decodeUnknownSync(RunnerTranscriptKeptSchema);

class TranscriptRefused extends Error {
  constructor(readonly status: number) {
    super(`The transcript store answered ${status}`);
  }
}

function keyOf(key: SessionKey): SessionKey {
  const { projectKey, sessionId, subpath } = key;

  return subpath === undefined ? { projectKey, sessionId } : { projectKey, sessionId, subpath };
}

interface SessionFile {
  readonly key: SessionKey;
  gzip: Buffer[] | undefined;
  unkept: boolean;
  appends: number;
}

export interface TranscriptStore
  extends Required<
    Pick<SessionStore, "append" | "load" | "listSessions" | "delete" | "listSubkeys">
  > {
  readonly keepFiles: () => Promise<void>;
  readonly filesDue: (unwritten: boolean) => boolean;
  readonly holdSandbox: () => Promise<void>;
  readonly letSandboxGo: () => Promise<void>;
}

const sessionFilesKept = (store: Pick<TranscriptStore, "keepFiles">) =>
  Effect.tryPromise(() => store.keepFiles()).pipe(
    Effect.timeout(FILES_KEPT_WITHIN),
    Effect.catch(() => Effect.logWarning("agent-runner: a session's file was not uploaded")),
  );

const sandboxCalled = (call: () => Promise<void>) =>
  Effect.tryPromise(call).pipe(
    Effect.timeout(SANDBOX_CALL_WITHIN),
    Effect.catch(() => Effect.logWarning("agent-runner: the sandbox's hold was not changed")),
    Effect.interruptible,
  );

export const turnFilesKept = Effect.fn("agent-runner/turnFilesKept")(function* (
  store: Pick<TranscriptStore, "filesDue" | "keepFiles" | "holdSandbox" | "letSandboxGo">,
  unwritten?: Effect.Effect<void>,
) {
  const written = unwritten ?? Effect.void;

  if (!store.filesDue(unwritten !== undefined)) {
    yield* Effect.forkScoped(written);

    return;
  }

  yield* sandboxCalled(store.holdSandbox);

  yield* Effect.andThen(written, sessionFilesKept(store)).pipe(
    Effect.ensuring(sandboxCalled(store.letSandboxGo)),
    Effect.forkScoped,
  );
});

function idOf({ projectKey, sessionId, subpath }: SessionKey): string {
  return JSON.stringify([projectKey, sessionId, subpath]);
}

export function transcriptStore(
  url: string,
  bearer: Redacted.Redacted,
  traceHeaders: Readonly<Record<string, string>>,
  options: { readonly inCloud: boolean; readonly fromLatestCompaction?: boolean },
): TranscriptStore {
  const files = new Map<string, SessionFile>();
  let holds = 0;
  const appending = Semaphore.makeUnsafe(1);
  const keeping = Semaphore.makeUnsafe(1);

  const alone = <A>(turns: Semaphore.Semaphore, run: () => Promise<A>): Promise<A> =>
    Effect.runPromise(
      turns.withPermit(Effect.tryPromise({ try: run, catch: (failure) => failure })),
    );

  const fileOf = (key: SessionKey): SessionFile => {
    const name = idOf(key);
    const held = files.get(name) ?? { key: keyOf(key), gzip: undefined, unkept: false, appends: 0 };
    files.set(name, held);

    return held;
  };

  const post = async (
    call: RunnerTranscriptCall,
    signal = AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS),
  ): Promise<WireValue> => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        ...traceHeaders,
        authorization: `Bearer ${Redacted.value(bearer)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(call),
      signal,
    });

    if (!response.ok) throw new TranscriptRefused(response.status);

    return response.json();
  };

  const read = (call: RunnerTranscriptCall): Promise<WireValue> => {
    const signal = AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS);

    return Effect.runPromise(
      Effect.tryPromise({ try: () => post(call, signal), catch: (failure) => failure }).pipe(
        Effect.retry({
          schedule: SERVICE_BACKOFF,
          times: START_READ_RETRIES,
          while: (failure) =>
            failure instanceof TranscriptRefused
              ? transientStatus(failure.status)
              : failure instanceof TypeError,
        }),
      ),
    );
  };

  const loadPages = async (
    key: SessionKey,
    fromLatestCompaction: boolean,
    take: (entries: SessionStoreEntry[]) => Promise<void> | void,
  ): Promise<void> => {
    let after: number | null = null;

    do {
      const page = decodePage(
        await read({
          call: RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE,
          key: keyOf(key),
          after,
          ...(fromLatestCompaction ? { fromLatestCompaction } : undefined),
        }),
      );

      // SAFETY: each entry is one the SDK appended through this store, carried back unchanged.
      await take(page.entries.map((entry) => entry as SessionStoreEntry));

      if (page.next !== null && after !== null && page.next <= after) {
        throw new Error("The transcript store answered a page that did not move on");
      }

      after = page.next;
    } while (after !== null);
  };

  const downloaded = async (key: SessionKey, fromLatestCompaction: boolean) => {
    const file = fileOf(key);
    const { appends } = file;
    const signal = AbortSignal.timeout(FILE_READ_TIMEOUT_MS);

    const { url: fileUrl } = decodeFile(
      await post({ call: RUNNER_TRANSCRIPTS.CALL.READ_FILE, key: file.key }, signal),
    );

    if (fileUrl === null) return undefined;
    const response = await fetch(fileUrl, { signal });

    if (!response.ok) throw new TranscriptRefused(response.status);
    const gzip = Buffer.from(await response.arrayBuffer());
    const entries = await readSessionFile(gzip, { fromLatestCompaction });

    if (file.appends !== appends)
      throw new Error("The session was added to while its file was read");
    file.gzip = [gzip];

    return entries;
  };

  const wholeFile = async (file: SessionFile): Promise<Buffer[]> => {
    const gzip: Buffer[] = [];
    await loadPages(file.key, false, async (entries) => {
      if (entries.length > 0) gzip.push(await gzippedLines(entries));
    });

    return gzip;
  };

  const keepFile = async (file: SessionFile): Promise<void> => {
    const { appends } = file;
    const whole = file.gzip ?? (await wholeFile(file));

    const { upload, body } = await alone(appending, async () => {
      if (file.appends !== appends) return { upload: null, body: undefined };
      file.gzip = whole;

      const answer = decodeUpload(
        await post({ call: RUNNER_TRANSCRIPTS.CALL.UPLOAD_FILE, key: file.key }),
      );

      file.unkept = false;

      return { upload: answer.upload, body: Buffer.concat(whole) };
    });

    if (upload === null) return;

    try {
      const put = await fetch(upload.url, {
        method: "PUT",
        headers: upload.headers,
        body,
        signal: AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS),
      });

      if (!put.ok) throw new TranscriptRefused(put.status);

      const { kept } = decodeKept(
        await post({
          call: RUNNER_TRANSCRIPTS.CALL.KEEP_FILE,
          key: file.key,
          fileId: upload.fileId,
        }),
      );

      if (!kept) throw new Error("The transcript store did not keep an uploaded session file");
    } catch (failure) {
      file.unkept = true;
      throw failure;
    }
  };

  return {
    append: (key, entries) =>
      alone(appending, async () => {
        const appended = post({ call: RUNNER_TRANSCRIPTS.CALL.APPEND, key: keyOf(key), entries });

        if (!options.inCloud) {
          await appended;

          return;
        }

        const file = fileOf(key);

        try {
          await appended;
          const lines = await gzippedLines(entries);
          file.gzip?.push(lines);
        } catch (failure) {
          file.gzip = undefined;
          throw failure;
        } finally {
          file.unkept = true;
          file.appends += 1;
        }
      }),
    load: async (key) => {
      const fromLatestCompaction =
        options.fromLatestCompaction === true && key.subpath === undefined;

      const held = options.inCloud
        ? await Effect.runPromise(
            Effect.tryPromise(() => downloaded(key, fromLatestCompaction)).pipe(
              Effect.catch(() =>
                Effect.as(
                  Effect.logWarning("agent-runner: a session's file was not read"),
                  undefined,
                ),
              ),
            ),
          )
        : undefined;

      if (held !== undefined) return held;

      const entries: SessionStoreEntry[] = [];
      await loadPages(key, fromLatestCompaction, (page) => {
        for (const entry of page) entries.push(entry);
      });

      return entries.length > 0 ? entries : null;
    },
    keepFiles: () =>
      alone(keeping, async () => {
        const failures: unknown[] = [];

        for (const file of files.values()) {
          if (file.unkept) await keepFile(file).catch((failure) => failures.push(failure));
        }

        if (failures.length > 0) throw new AggregateError(failures, "A session file was not kept");
      }),
    filesDue: (unwritten) =>
      options.inCloud && (unwritten || [...files.values()].some((file) => file.unkept)),
    holdSandbox: async () => {
      holds += 1;
      await post({ call: RUNNER_TRANSCRIPTS.CALL.HOLD_SANDBOX });
    },
    letSandboxGo: async () => {
      holds -= 1;

      if (holds === 0) await post({ call: RUNNER_TRANSCRIPTS.CALL.LET_SANDBOX_GO });
    },
    listSessions: async (projectKey) => {
      const answer = decodeSessions(
        await post({ call: RUNNER_TRANSCRIPTS.CALL.LIST_SESSIONS, projectKey }),
      );

      return [...answer.sessions];
    },
    delete: (key) =>
      alone(keeping, async () => {
        await post({ call: RUNNER_TRANSCRIPTS.CALL.DELETE, key: keyOf(key) });

        for (const [name, file] of files) {
          const { projectKey, sessionId, subpath } = file.key;
          const within = projectKey === key.projectKey && sessionId === key.sessionId;

          if (within && (key.subpath === undefined || key.subpath === subpath)) files.delete(name);
        }
      }),
    listSubkeys: async (key) => {
      const answer = decodeSubkeys(
        await read({
          call: RUNNER_TRANSCRIPTS.CALL.LIST_SUBKEYS,
          key: { projectKey: key.projectKey, sessionId: key.sessionId },
        }),
      );

      return [...answer.subkeys];
    },
  };
}

type SubagentStore = Required<Pick<SessionStore, "load" | "listSubkeys">>;

export function subagentsReadOnceListed<Store extends SubagentStore>(store: Store): Store {
  const reads = new Map<string, ReturnType<SubagentStore["load"]>>();
  let unread: SessionKey[] = [];

  const readAhead = () => {
    for (const key of unread.splice(0, LISTED_SUBAGENTS_READ_AHEAD - reads.size)) {
      const read = store.load(key);
      read.catch(() => undefined);
      reads.set(idOf(key), read);
    }
  };

  return {
    ...store,
    listSubkeys: async (key) => {
      const subkeys = await store.listSubkeys(key);
      reads.clear();
      unread = subkeys.map((subpath) => ({ ...key, subpath }));
      readAhead();

      return subkeys;
    },
    load: (key) => {
      const id = idOf(key);
      const read = reads.get(id);

      if (read === undefined) return store.load(key);

      for (const listed of reads.keys()) {
        reads.delete(listed);

        if (listed === id) break;
      }

      readAhead();

      return read;
    },
  };
}
