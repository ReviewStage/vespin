import { existsSync } from "node:fs";
import { mkdir, open, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import { type Cause, Effect, Predicate } from "effect";
import { RUNNER_TRANSCRIPTS, rolloutSubpathContained } from "./protocol.js";
import { TranscriptRefused, type transcriptStore } from "./transcripts.js";

const CODEX_PROJECT = RUNNER_TRANSCRIPTS.CODEX_PROJECT;

type TranscriptStore = ReturnType<typeof transcriptStore>;

export interface RolloutMirror {
  readonly store: TranscriptStore;
  readonly threadId: string;
  readonly path: string;
  readonly subpath: string;
  sent: number;
}

export function rolloutFailureKind({ cause }: Cause.UnknownError): string {
  if (cause instanceof TranscriptRefused) return cause.message;

  if (Predicate.hasProperty(cause, "code") && Predicate.isString(cause.code)) return cause.code;

  return cause instanceof Error ? cause.name : "unknown";
}

export const restoreRollouts = Effect.fn("agent-runner/codex/restoreRollouts")(function* (
  store: TranscriptStore,
  codexHome: string,
  threadId: string,
) {
  const key = { projectKey: CODEX_PROJECT, sessionId: threadId };
  const subpaths = yield* Effect.tryPromise(() => store.listSubkeys(key));

  for (const subpath of subpaths) {
    if (!rolloutSubpathContained(subpath)) continue;
    const path = join(codexHome, subpath);

    if (existsSync(path)) continue;
    const entries = yield* Effect.tryPromise(() => store.load({ ...key, subpath }));

    if (entries === null) continue;
    const text = entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
    yield* Effect.tryPromise(async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text, { flag: "wx" }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      });
    });
  }
});

export const openRolloutMirror = Effect.fn("agent-runner/codex/openRolloutMirror")(function* (
  store: TranscriptStore,
  codexHome: string,
  threadId: string,
  path: string,
  held: boolean,
) {
  const sent = yield* Effect.tryPromise(async () => {
    if (!held || !existsSync(path)) return 0;
    const file = await open(path);

    try {
      return (await file.stat()).size;
    } finally {
      await file.close();
    }
  });

  return {
    store,
    threadId,
    path,
    subpath: relative(codexHome, path),
    sent,
  } satisfies RolloutMirror;
});

export const mirrorRollout = Effect.fn("agent-runner/codex/mirrorRollout")(function* (
  mirror: RolloutMirror,
) {
  const read = yield* Effect.tryPromise(async () => {
    if (!existsSync(mirror.path)) return { entries: [], bytes: 0 };
    const file = await open(mirror.path);

    try {
      const size = (await file.stat()).size;
      const bytes = Buffer.alloc(Math.max(0, size - mirror.sent));
      await file.read(bytes, 0, bytes.length, mirror.sent);
      const end = bytes.lastIndexOf(0x0a) + 1;

      const entries = bytes
        .subarray(0, end)
        .toString("utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line): SessionStoreEntry => JSON.parse(line));

      return { entries, bytes: end };
    } finally {
      await file.close();
    }
  });

  if (read.entries.length === 0) return;
  const key = { projectKey: CODEX_PROJECT, sessionId: mirror.threadId, subpath: mirror.subpath };
  yield* Effect.tryPromise(() => mirror.store.append(key, read.entries));
  mirror.sent += read.bytes;
});
