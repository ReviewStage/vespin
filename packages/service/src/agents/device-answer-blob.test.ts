import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { scopedDb } from "@repo/database/core/scoped-db";
import {
  claimDeviceAgentRequest,
  deviceAgentRequestAnswer,
  queueDeviceAgentRequest,
  withdrawDeviceAgentRequest,
} from "@repo/database/models/device-agent-store";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { deviceDb, getTestDB } from "@repo/database/testing";
import {
  DEVICE_AGENT_REQUEST_KIND,
  type DeviceAgentAnswer,
} from "@repo/features/device-agent-wire";
import { Viewer } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { purgeAttachmentBlobs } from "../storage/attachment-blob-purge.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { openLocalAgent } from "../testing/local-agent.js";
import { keptDeviceAnswer, readDeviceAnswer } from "./device-answer-blob.js";

const KIND = DEVICE_AGENT_REQUEST_KIND;

const bytesOf = (text: string) => new TextEncoder().encode(text);

const ANSWERS: readonly DeviceAgentAnswer[] = [
  { kind: KIND.READ_FILE, bytes: bytesOf("line one\n") },
  { kind: KIND.READ_FILE, bytes: new Uint8Array() },
  { kind: KIND.READ_FILE, bytes: null },
  { kind: KIND.PROBE_FILE, size: 12, head: bytesOf("a\nb") },
  { kind: KIND.PROBE_FILE, size: null, head: new Uint8Array() },
  { kind: KIND.DIFF_CHECKOUT, exit: 0, diff: "+one\n-two\n" },
  { kind: KIND.UPLOAD_FILE, uploaded: true },
  { kind: KIND.UPLOAD_FILE, uploaded: false },
  { kind: KIND.FETCH_FILE, fetched: true },
  { kind: KIND.FETCH_FILE, fetched: false },
];

const queued = (kind: DeviceAgentAnswer["kind"]) =>
  Effect.gen(function* () {
    const { userId, deviceId, agent } = yield* openLocalAgent();
    const id = randomUUID();
    yield* queueDeviceAgentRequest(userId, { id, agentId: agent.id, kind, args: {} });

    return { id, userId, deviceId, db: yield* deviceDb(userId, deviceId) };
  });

const claimed = (request: Effect.Success<ReturnType<typeof queued>>) =>
  Effect.gen(function* () {
    const { userId, deviceId } = request;
    const db = scopedDb(yield* Database).for(Viewer.cases.Device.make({ userId, deviceId }));
    yield* claimDeviceAgentRequest(db, request.id);
  });

it.layer(getTestDB())("a Mac's answer kept in the Blob store", (it) => {
  it.effect("every answer reads back as it was sent, and its object goes with its request", () => {
    const store = memoryBlobStore();

    return Effect.gen(function* () {
      for (const answer of ANSWERS) {
        const request = yield* queued(answer.kind);
        yield* claimed(request);
        assert.equal(yield* keptDeviceAnswer(request.db, request.id, answer), true);

        const row = Option.getOrThrow(yield* deviceAgentRequestAnswer(request.userId, request.id));
        yield* purgeAttachmentBlobs();
        assert.deepEqual(yield* readDeviceAnswer(row), answer);
        assert.equal(store.objects.size, row.blobKey === null ? 0 : 1);

        yield* withdrawDeviceAgentRequest(request.userId, request.id);
        yield* purgeAttachmentBlobs();
        assert.equal(store.objects.size, 0);
      }
    }).pipe(Effect.provide(store.layer));
  });

  it.effect("an answer no claimed request takes leaves its object tombstoned for later", () => {
    const store = memoryBlobStore();

    return Effect.gen(function* () {
      const request = yield* queued(KIND.UPLOAD_FILE);
      const answer = { kind: KIND.UPLOAD_FILE, uploaded: true } as const;
      assert.equal(yield* keptDeviceAnswer(request.db, request.id, answer), false);

      const [key] = store.objects.keys();
      assert.ok(key !== undefined, "the answer was uploaded before its request refused it");
      const db = yield* Database;

      const [tombstone] = yield* db
        .select({ createdAt: attachmentBlobTombstone.createdAt })
        .from(attachmentBlobTombstone)
        .where(eq(attachmentBlobTombstone.key, key));

      assert.ok(tombstone !== undefined && tombstone.createdAt > new Date());
    }).pipe(Effect.provide(store.layer));
  });
});
