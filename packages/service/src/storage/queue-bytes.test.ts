import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  claimDeviceAgentRequest,
  deviceAgentRequestAnswer,
  queueDeviceAgentRequest,
} from "@repo/database/models/device-agent-store";
import {
  claimMachineCommand,
  queueMachineCommand,
  withdrawMachineCommand,
} from "@repo/database/models/machine-command-store";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { user } from "@repo/database/schemas/auth";
import { deviceAgentRequest } from "@repo/database/schemas/device-agent";
import { machineCommand } from "@repo/database/schemas/machine-command";
import { getTestDB, openAccount } from "@repo/database/testing";
import { DEVICE_AGENT_REQUEST_KIND } from "@repo/features/device-agent-wire";
import { COMPUTER_ACTION, MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { dueCheckListener } from "../due-checks/due-checks.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { openLocalAgent } from "../testing/local-agent.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "./blob-store.js";
import {
  readDeviceAgentAnswer,
  readMachineCommandRecording,
  storeDeviceAgentAnswer,
  storeMachineCommandRecording,
} from "./queue-bytes.js";

const MP4 = new Uint8Array([1, 2, 3, 4]);

const FILE_ANSWER = {
  kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
  bytes: new TextEncoder().encode("line one\n"),
} as const;

const blobs = memoryBlobStore();

const services = Layer.provideMerge(
  dueCheckListener,
  Layer.mergeAll(getTestDB(), blobs.layer, noNetwork, memorySandbox().layer),
);

const recordingKey = (userId: string, id: string) => `machine-command/${userId}/${id}/recording`;

const tombstonedKeys = Effect.gen(function* () {
  const db = yield* Database;
  const rows = yield* db.select({ key: attachmentBlobTombstone.key }).from(attachmentBlobTombstone);

  return rows.map((row) => row.key);
});

const claimedCommand = (userId: string) =>
  Effect.gen(function* () {
    const id = randomUUID();
    yield* queueMachineCommand(userId, {
      id,
      kind: MACHINE_COMMAND_KIND.COMPUTER,
      action: { op: COMPUTER_ACTION.STOP_RECORDING },
      conversationId: randomUUID(),
      timeoutSeconds: 60,
    });

    const claimed = yield* claimMachineCommand(userId, id, new Date(0), [
      MACHINE_COMMAND_KIND.COMPUTER,
    ]);

    expect(Option.isSome(claimed)).toBe(true);

    return id;
  });

const claimedRequest = Effect.gen(function* () {
  const { userId, deviceId, agent } = yield* openLocalAgent();
  const id = randomUUID();
  yield* queueDeviceAgentRequest(userId, {
    id,
    agentId: agent.id,
    kind: DEVICE_AGENT_REQUEST_KIND.READ_FILE,
    args: { path: "/tmp/notes.txt" },
  });
  yield* claimDeviceAgentRequest(userId, deviceId, id);

  return { userId, deviceId, id, key: `device-agent-request/${userId}/${id}/bytes` };
});

it.layer(services)("the bytes a Mac answers a queued row with", (it) => {
  it.effect(
    "a recording is stored outside the row, read by its account alone, and purged once withdrawn",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const other = yield* openAccount;
        const id = yield* claimedCommand(owner);
        const db = yield* Database;

        expect(yield* storeMachineCommandRecording(owner, id, MP4)).toBe(true);

        const [row] = yield* db
          .select({ inline: machineCommand.recording, bytes: machineCommand.recordingBytes })
          .from(machineCommand)
          .where(eq(machineCommand.id, id));

        expect(row).toEqual({ inline: null, bytes: MP4.byteLength });
        expect(yield* readMachineCommandRecording(owner, id)).toEqual(MP4);
        expect(yield* readMachineCommandRecording(other, id)).toBeUndefined();

        yield* withdrawMachineCommand(owner, id);
        yield* TestClock.adjust(Duration.seconds(10));

        expect(blobs.objects.has(recordingKey(owner, id))).toBe(false);
      }),
  );

  it.effect("a recording kept in the row by the release before is still read", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const id = yield* claimedCommand(owner);
      const db = yield* Database;
      yield* db.update(machineCommand).set({ recording: MP4 }).where(eq(machineCommand.id, id));

      expect(yield* readMachineCommandRecording(owner, id)).toEqual(MP4);
    }),
  );

  it.effect(
    "a recording for a command already withdrawn is refused and its object tombstoned",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const id = randomUUID();

        expect(yield* storeMachineCommandRecording(owner, id, MP4)).toBe(false);
        expect(yield* tombstonedKeys).toContain(recordingKey(owner, id));
      }),
  );

  it.effect("deleting the account tombstones every object its rows name", () =>
    Effect.gen(function* () {
      const { userId, deviceId, id, key } = yield* claimedRequest;
      const commandId = yield* claimedCommand(userId);
      const db = yield* Database;
      yield* storeDeviceAgentAnswer(userId, deviceId, id, FILE_ANSWER);
      yield* storeMachineCommandRecording(userId, commandId, MP4);

      yield* db.delete(user).where(eq(user.id, userId));

      expect(yield* tombstonedKeys).toEqual(
        expect.arrayContaining([key, recordingKey(userId, commandId)]),
      );
    }),
  );

  it.effect(
    "an answer whose upload fails leaves the request unanswered, and a retry answers it",
    () =>
      Effect.gen(function* () {
        const { userId, deviceId, id, key } = yield* claimedRequest;
        const store = yield* BlobStore;

        const failed = yield* Effect.flip(
          Effect.provideService(
            storeDeviceAgentAnswer(userId, deviceId, id, FILE_ANSWER),
            BlobStore,
            {
              ...store,
              put: () =>
                Effect.fail(
                  new BlobStoreFailure({
                    operation: BLOB_STORE_OPERATION.PUT,
                    reason: BLOB_STORE_FAILURE.REQUEST,
                    pathnames: [key],
                  }),
                ),
            },
          ),
        );

        expect(failed).toBeInstanceOf(BlobStoreFailure);
        expect(yield* deviceAgentRequestAnswer(userId, id)).toEqual(Option.none());

        expect(yield* storeDeviceAgentAnswer(userId, deviceId, id, FILE_ANSWER)).toBe(true);
        const stored = Option.getOrThrow(yield* deviceAgentRequestAnswer(userId, id));
        const db = yield* Database;

        const [row] = yield* db
          .select({ inline: deviceAgentRequest.bytes, byteCount: deviceAgentRequest.byteCount })
          .from(deviceAgentRequest)
          .where(eq(deviceAgentRequest.id, id));

        expect(row).toEqual({ inline: null, byteCount: FILE_ANSWER.bytes.byteLength });
        expect(yield* readDeviceAgentAnswer(stored)).toEqual(FILE_ANSWER);
      }),
  );
});
