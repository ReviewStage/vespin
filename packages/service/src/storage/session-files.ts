import { randomUUID } from "node:crypto";
import {
  RUNNER_TRANSCRIPTS,
  type RunnerTranscriptFile,
  type RunnerTranscriptKept,
  type RunnerTranscriptUpload,
} from "@repo/agent-runner/protocol";
import {
  currentSessionFile,
  holdSessionFile,
  holdsSession,
  nameSessionFile,
  type SessionFileTarget,
} from "@repo/database/models/claude-session-entries";
import { SESSION_FILE_PREFIX } from "@repo/database/schemas/claude-session-entry";
import { Effect, Option } from "effect";
import { BlobStore } from "./blob-store.js";

const SESSION_FILE = {
  EXTENSION: ".jsonl.gz",
  MAX_BYTES: 512 * 1024 * 1024,
  URL_SECONDS: 15 * 60,
} as const;

function sessionFilePath(conversationId: string, fileId: string): string {
  return `${SESSION_FILE_PREFIX}/${conversationId}/${fileId}${SESSION_FILE.EXTENSION}`;
}

export const sessionFileRead = /* @__PURE__ */ Effect.fn("storage/sessionFileRead")(function* (
  target: SessionFileTarget,
) {
  const file = yield* currentSessionFile(target);

  if (Option.isNone(file)) return { url: null } satisfies RunnerTranscriptFile;
  const store = yield* BlobStore;

  return {
    url: yield* store.presignGet(file.value, { validForSeconds: SESSION_FILE.URL_SECONDS }),
  } satisfies RunnerTranscriptFile;
});

export const sessionFileUpload = /* @__PURE__ */ Effect.fn("storage/sessionFileUpload")(function* (
  target: SessionFileTarget,
) {
  const { userId, conversationId, key } = target;

  if (!(yield* holdsSession(userId, conversationId, key.sessionId))) {
    return { upload: null } satisfies RunnerTranscriptUpload;
  }

  const fileId = randomUUID();
  const path = sessionFilePath(conversationId, fileId);
  yield* holdSessionFile(path);

  const presigned = yield* (yield* BlobStore).presignPut(path, {
    contentType: RUNNER_TRANSCRIPTS.FILE_TYPE,
    maxBytes: SESSION_FILE.MAX_BYTES,
    validForSeconds: SESSION_FILE.URL_SECONDS,
  });

  return { upload: { fileId, ...presigned } } satisfies RunnerTranscriptUpload;
});

export const sessionFileKept = /* @__PURE__ */ Effect.fn("storage/sessionFileKept")(function* (
  target: SessionFileTarget,
  fileId: string,
) {
  const path = sessionFilePath(target.conversationId, fileId);
  const landed = yield* (yield* BlobStore).head(path);

  const kept = Option.isSome(landed) && (yield* nameSessionFile(target, path));

  return { kept } satisfies RunnerTranscriptKept;
});
