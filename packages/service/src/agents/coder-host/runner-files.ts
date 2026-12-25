import { randomUUID } from "node:crypto";
import type { Agent } from "@repo/database/models/agent-store";
import { tombstoneUnwrittenUploads } from "@repo/database/models/attachment-blob-tombstones";
import {
  swapWaitingRunnerWords,
  waitingRunnerFiles,
} from "@repo/database/models/runner-line-store";
import type { RunnerLineFile, StoredRunnerLineFile } from "@repo/database/schemas/runner-line";
import type { SandboxFile } from "@repo/sandbox";
import { Array as Arr, Effect, Option, Predicate } from "effect";
import { FAN_OUT } from "../../fan-out.js";
import { logStoreFailure } from "../../http/store-failure.js";
import {
  BlobStore,
  type BlobStoreFailure,
  isBlobStoreUnconfigured,
  logBlobStoreFailure,
} from "../../storage/blob-store.js";
import { type FileWordsSwap, missedFileSwap } from "../attached-files.js";
import type { MachinePlace } from "../machine/agent-machine.js";
import { withStagedFiles } from "../machine/stored-file-fetch.js";
import type { RunnerContext } from "./runner-context.js";
import { isStoredRunnerFile, type RunnerFile, type RunnerMessage } from "./runner-message.js";

function jsonWords(words: string): string {
  return JSON.stringify(words).slice(1, -1);
}

function jsonSwap(swap: FileWordsSwap): FileWordsSwap {
  return { written: jsonWords(swap.written), missed: jsonWords(swap.missed) };
}

function waitingFileOf(file: RunnerLineFile): RunnerFile {
  if (isStoredRunnerFile(file)) return file;

  return {
    path: file.path,
    contents: new Uint8Array(Buffer.from(file.contents, "base64")),
    mode: file.mode,
  };
}

const readBack = (file: StoredRunnerLineFile) =>
  Effect.gen(function* () {
    const store = yield* BlobStore;
    const bytes = yield* store.get(file.blobKey);

    if (Option.isNone(bytes)) {
      yield* Effect.logWarning(`a runner line's file is no longer kept: ${file.path}`);

      return Option.none<SandboxFile>();
    }

    return Option.some<SandboxFile>({ path: file.path, contents: bytes.value, mode: file.mode });
  });

const runnerFilesWritten = (
  ctx: RunnerContext,
  place: MachinePlace,
  files: readonly RunnerFile[],
  fetches: boolean,
) =>
  Effect.gen(function* () {
    const stored = files.filter(isStoredRunnerFile);
    const inline = files.filter((file): file is SandboxFile => !isStoredRunnerFile(file));

    if (!fetches) {
      const readBacks = yield* Effect.forEach(stored, readBack, { concurrency: FAN_OUT.STORAGE });

      const unread = stored.filter((_, index) => Option.isNone(readBacks[index] ?? Option.none()));

      const written = [...inline, ...Arr.getSomes(readBacks)];

      if (written.length > 0) yield* ctx.machine.writeFiles(place, written);

      return unread.map((file) => file.path);
    }

    if (inline.length === 0) {
      return stored.length > 0 ? yield* ctx.machine.fetchFiles(place, stored) : [];
    }

    const staged = yield* withStagedFiles(
      inline,
      (stagedFiles) => ctx.machine.fetchFiles(place, [...stored, ...stagedFiles]),
      (keys, ttlSeconds) =>
        tombstoneUnwrittenUploads([{ id: randomUUID(), keys }], ttlSeconds).pipe(
          Effect.as(true),
          Effect.tapError(logStoreFailure),
          Effect.orElseSucceed(() => false),
        ),
    ).pipe(
      Effect.catchIf(
        (failure): failure is BlobStoreFailure => Predicate.isTagged(failure, "BlobStoreFailure"),
        (failure) =>
          Effect.andThen(
            isBlobStoreUnconfigured(failure) ? Effect.void : logBlobStoreFailure(failure),
            Effect.succeedNone,
          ),
      ),
    );

    if (Option.isSome(staged)) return staged.value;
    yield* ctx.machine.writeFiles(place, inline);

    return stored.length > 0 ? yield* ctx.machine.fetchFiles(place, stored) : [];
  });

export const filesWritten = (
  ctx: RunnerContext,
  place: MachinePlace,
  message: RunnerMessage,
  named: readonly RunnerFile[] = [],
) => runnerFilesWritten(ctx, place, [...message.files, ...named], message.fetches);

export const waitingFilesWritten = (
  ctx: RunnerContext,
  agent: Agent,
  place: MachinePlace,
  fetches: boolean,
) =>
  Effect.gen(function* () {
    const kept = yield* waitingRunnerFiles(ctx.userId, agent.id);

    if (kept.length === 0) return;
    const missed = yield* runnerFilesWritten(ctx, place, kept.map(waitingFileOf), fetches);

    yield* Effect.forEach(
      missed,
      (path) => swapWaitingRunnerWords(ctx.userId, agent.id, jsonSwap(missedFileSwap(path))),
      { discard: true },
    );
  });
