import { randomUUID } from "node:crypto";
import type { DeviceDatabase } from "@repo/database/core/scoped-db";
import {
  type AnsweredDeviceAgentRequest,
  answerDeviceAgentRequest,
} from "@repo/database/models/device-agent-store";
import {
  DEVICE_AGENT_REQUEST_KIND,
  type DeviceAgentAnswer,
  type DeviceAgentRequestKind,
} from "@repo/features/device-agent-wire";
import { Effect, Exit, Option } from "effect";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
  logBlobStoreFailure,
} from "../storage/blob-store.js";

const DEVICE_ANSWER_BLOB = {
  PATH_PREFIX: "device-answers/",
  CONTENT_TYPE: "application/octet-stream",
} as const;

const ANSWER_LINE_END = 0x0a;

const UPLOADED_MARK = "1";

function answerBytes(answer: DeviceAgentAnswer): Uint8Array | null {
  const encoder = new TextEncoder();

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.READ_FILE) return answer.bytes;

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE) {
    return encoder.encode(answer.uploaded ? UPLOADED_MARK : "");
  }

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.FETCH_FILE) {
    return encoder.encode(answer.fetched ? UPLOADED_MARK : "");
  }

  if (answer.kind === DEVICE_AGENT_REQUEST_KIND.PROBE_FILE) {
    const size = encoder.encode(`${answer.size ?? ""}\n`);
    const kept = new Uint8Array(size.byteLength + answer.head.byteLength);
    kept.set(size);
    kept.set(answer.head, size.byteLength);

    return kept;
  }

  return encoder.encode(`${answer.exit}\n${answer.diff}`);
}

function probeOf(kept: Uint8Array): DeviceAgentAnswer {
  const line = kept.indexOf(ANSWER_LINE_END);
  const head = new TextDecoder().decode(line === -1 ? kept : kept.subarray(0, line));
  const size = head === "" ? Number.NaN : Number(head);

  return {
    kind: DEVICE_AGENT_REQUEST_KIND.PROBE_FILE,
    size: Number.isSafeInteger(size) && size >= 0 ? size : null,
    head: line === -1 ? new Uint8Array() : kept.slice(line + 1),
  };
}

function answerOf(kind: DeviceAgentRequestKind, read: Uint8Array | null): DeviceAgentAnswer {
  if (kind === DEVICE_AGENT_REQUEST_KIND.READ_FILE) return { kind, bytes: read };
  const bytes = read ?? new Uint8Array();

  if (kind === DEVICE_AGENT_REQUEST_KIND.PROBE_FILE) return probeOf(bytes);

  if (kind === DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE) {
    return { kind, uploaded: new TextDecoder().decode(bytes) === UPLOADED_MARK };
  }

  if (kind === DEVICE_AGENT_REQUEST_KIND.FETCH_FILE) {
    return { kind, fetched: new TextDecoder().decode(bytes) === UPLOADED_MARK };
  }

  const kept = new TextDecoder().decode(bytes);
  const line = kept.indexOf("\n");
  const head = line === -1 ? kept : kept.slice(0, line);
  const exit = head === "" ? Number.NaN : Number(head);

  return {
    kind,
    exit: Number.isInteger(exit) ? exit : 1,
    diff: line === -1 ? "" : kept.slice(line + 1),
  };
}

export const keptDeviceAnswer = /* @__PURE__ */ Effect.fn("agents/keptDeviceAnswer")(function* (
  db: DeviceDatabase,
  id: string,
  answer: DeviceAgentAnswer,
) {
  const bytes = answerBytes(answer);

  if (bytes === null || bytes.byteLength === 0) {
    return yield* answerDeviceAgentRequest(db, id, {
      blobKey: null,
      byteCount: bytes === null ? null : 0,
    });
  }

  const store = yield* BlobStore;
  const blobKey = `${DEVICE_ANSWER_BLOB.PATH_PREFIX}${randomUUID()}`;

  return yield* store.put(blobKey, bytes, DEVICE_ANSWER_BLOB.CONTENT_TYPE).pipe(
    Effect.andThen(answerDeviceAgentRequest(db, id, { blobKey, byteCount: bytes.byteLength })),
    Effect.onExit((exit) =>
      Exit.isSuccess(exit) && exit.value
        ? Effect.void
        : store.delete([blobKey]).pipe(Effect.tapError(logBlobStoreFailure), Effect.ignore),
    ),
  );
});

export const readDeviceAnswer = /* @__PURE__ */ Effect.fn("agents/readDeviceAnswer")(function* ({
  kind,
  blobKey,
  byteCount,
}: AnsweredDeviceAgentRequest) {
  if (blobKey === null) return answerOf(kind, byteCount === null ? null : new Uint8Array());

  const store = yield* BlobStore;
  const found = yield* store.get(blobKey);

  if (Option.isNone(found)) {
    return yield* new BlobStoreFailure({
      operation: BLOB_STORE_OPERATION.GET,
      reason: BLOB_STORE_FAILURE.REQUEST,
      pathnames: [blobKey],
    });
  }

  return answerOf(kind, found.value);
});
