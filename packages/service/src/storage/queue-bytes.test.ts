import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  claimDeviceAgentRequest,
  deviceAgentRequestAnswer,
  queueDeviceAgentRequest,
  withdrawDeviceAgentRequest,
  withdrawExpiredDeviceAgentRows,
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
import { deviceDb, getTestDB, openAccount } from "@repo/database/testing";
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

const objectsOf = (id: string) => [...blobs.objects.keys()].filter((key) => key.includes(id));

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

    const claimed = yield* claimMachineCommand(yield* memberDb(userId), id, new Date(0), [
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
  const host = yield* deviceDb(userId, deviceId);
  yield* claimDeviceAgentRequest(host, id);

  return { userId, host, id };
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

        expect(yield* storeMachineCommandRecording(yield* memberDb(owner), id, MP4)).toBe(true);

        const [row] = yield* db
          .select({ inline: machineCommand.recording, bytes: machineCommand.recordingBytes })
          .from(machineCommand)
          .where(eq(machineCommand.id, id));

        expect(row).toEqual({ inline: null, bytes: MP4.byteLength });
        expect(yield* readMachineCommandRecording(owner, id)).toEqual(MP4);
        expect(yield* readMachineCommandRecording(other, id)).toBeUndefined();

        yield* withdrawMachineCommand(owner, id);
        yield* TestClock.adjust(Duration.seconds(10));

        expect(objectsOf(id)).toEqual([]);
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

  it.effect("an answer kept in the row by the release before is still read", () =>
    Effect.gen(function* () {
      const { userId, id } = yield* claimedRequest;
      const db = yield* Database;
      yield* db
        .update(deviceAgentRequest)
        .set({ bytes: FILE_ANSWER.bytes, settledAt: new Date(0) })
        .where(eq(deviceAgentRequest.id, id));

      const stored = Option.getOrThrow(yield* deviceAgentRequestAnswer(userId, id));

      expect(yield* readDeviceAgentAnswer(stored)).toEqual(FILE_ANSWER);
    }),
  );

  it.effect("bytes for a row that is not the caller's, or not waiting, are never uploaded", () =>
    Effect.gen(function* () {
      const { host, id } = yield* claimedRequest;
      const other = yield* claimedRequest;
      const commandId = yield* claimedCommand(host.userId);
      const stranger = yield* memberDb(other.userId);

      expect(yield* storeDeviceAgentAnswer(other.host, id, FILE_ANSWER)).toBe(false);
      expect(yield* storeMachineCommandRecording(stranger, commandId, MP4)).toBe(false);
      expect([...objectsOf(id), ...objectsOf(commandId)]).toEqual([]);

      yield* storeDeviceAgentAnswer(host, id, FILE_ANSWER);

      expect(yield* storeDeviceAgentAnswer(host, id, FILE_ANSWER)).toBe(false);
      expect(objectsOf(id)).toHaveLength(1);
    }),
  );

  it.effect("a recording whose object cannot be read is absent, not a failed command", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const id = yield* claimedCommand(owner);
      yield* storeMachineCommandRecording(yield* memberDb(owner), id, MP4);

      for (const key of objectsOf(id)) blobs.objects.delete(key);

      expect(yield* readMachineCommandRecording(owner, id)).toBeUndefined();
    }),
  );

  it.effect(
    "a write that loses the race leaves the accepted bytes and tombstones only its own",
    () =>
      Effect.gen(function* () {
        const { userId, host, id } = yield* claimedRequest;
        const commandId = yield* claimedCommand(userId);
        const member = yield* memberDb(userId);
        const store = yield* BlobStore;
        const context = yield* Effect.context<DatabaseServices>();
        const late = new Uint8Array([9]);

        const beatenBy = (first: ReturnType<typeof storeDeviceAgentAnswer>) => ({
          ...store,
          put: (...put: Parameters<typeof store.put>) =>
            Effect.andThen(
              store.put(...put),
              first.pipe(Effect.provideContext(context), Effect.orDie, Effect.asVoid),
            ),
        });

        const answered = yield* Effect.provideService(
          storeDeviceAgentAnswer(host, id, { ...FILE_ANSWER, bytes: late }),
          BlobStore,
          beatenBy(
            Effect.provideService(storeDeviceAgentAnswer(host, id, FILE_ANSWER), BlobStore, store),
          ),
        );

        const recorded = yield* Effect.provideService(
          storeMachineCommandRecording(member, commandId, late),
          BlobStore,
          beatenBy(
            Effect.provideService(
              storeMachineCommandRecording(member, commandId, MP4),
              BlobStore,
              store,
            ),
          ),
        );

        const tombstoned = yield* tombstonedKeys;
        const stored = Option.getOrThrow(yield* deviceAgentRequestAnswer(userId, id));

        const accepted = (key: string) =>
          blobs.objects.get(key)?.bytes.byteLength !== late.byteLength;

        const written = [...objectsOf(id), ...objectsOf(commandId)];

        expect([answered, recorded]).toEqual([false, false]);
        expect(written).toHaveLength(4);
        expect(written.filter((key) => !tombstoned.includes(key))).toEqual(
          written.filter(accepted),
        );
        expect(yield* readDeviceAgentAnswer(stored)).toEqual(FILE_ANSWER);
        expect(yield* readMachineCommandRecording(userId, commandId)).toEqual(MP4);
      }),
  );

  it.effect(
    "another account withdraws none of the owner's rows, nor tombstones their objects",
    () =>
      Effect.gen(function* () {
        const { userId, host, id } = yield* claimedRequest;
        const commandId = yield* claimedCommand(userId);
        const other = yield* openAccount;
        yield* storeDeviceAgentAnswer(host, id, FILE_ANSWER);
        yield* storeMachineCommandRecording(yield* memberDb(userId), commandId, MP4);

        yield* withdrawMachineCommand(other, commandId);
        yield* withdrawDeviceAgentRequest(other, id);
        yield* withdrawExpiredDeviceAgentRows(other, new Date("2100-01-01"));

        const stored = Option.getOrThrow(yield* deviceAgentRequestAnswer(userId, id));
        const tombstoned = yield* tombstonedKeys;
        const owned = [...objectsOf(id), ...objectsOf(commandId)];

        expect(yield* readDeviceAgentAnswer(stored)).toEqual(FILE_ANSWER);
        expect(yield* readMachineCommandRecording(userId, commandId)).toEqual(MP4);
        expect(owned).toHaveLength(2);
        expect(tombstoned.filter((key) => owned.includes(key))).toEqual([]);
      }),
  );

  it.effect("deleting the account tombstones every object its rows name", () =>
    Effect.gen(function* () {
      const { userId, host, id } = yield* claimedRequest;
      const commandId = yield* claimedCommand(userId);
      const db = yield* Database;
      yield* storeDeviceAgentAnswer(host, id, FILE_ANSWER);
      yield* storeMachineCommandRecording(yield* memberDb(userId), commandId, MP4);

      expect([objectsOf(id).length, objectsOf(commandId).length]).toEqual([1, 1]);
      yield* db.delete(user).where(eq(user.id, userId));

      expect(yield* tombstonedKeys).toEqual(
        expect.arrayContaining([...objectsOf(id), ...objectsOf(commandId)]),
      );
    }),
  );

  it.effect(
    "an answer whose upload fails leaves the request unanswered, and a retry answers it",
    () =>
      Effect.gen(function* () {
        const { userId, host, id } = yield* claimedRequest;
        const store = yield* BlobStore;

        const failed = yield* Effect.flip(
          Effect.provideService(storeDeviceAgentAnswer(host, id, FILE_ANSWER), BlobStore, {
            ...store,
            put: () =>
              Effect.fail(
                new BlobStoreFailure({
                  operation: BLOB_STORE_OPERATION.PUT,
                  reason: BLOB_STORE_FAILURE.REQUEST,
                  pathnames: [],
                }),
              ),
          }),
        );

        expect(failed).toBeInstanceOf(BlobStoreFailure);
        expect(yield* deviceAgentRequestAnswer(userId, id)).toEqual(Option.none());

        expect(yield* storeDeviceAgentAnswer(host, id, FILE_ANSWER)).toBe(true);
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
