import { Effect, Option, Path, Schema, Semaphore } from "effect";
import * as FileSystem from "effect/FileSystem";
import { readHostDevice } from "./host-device-record.js";

const DEVICE_IDS_FILE = "mac-device.json";

const DeviceIdsSchema = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String));

type DeviceIds = typeof DeviceIdsSchema.Type;

const NO_DEVICE_IDS: DeviceIds = {};

const decodeDeviceIds = Schema.decodeUnknownEffect(DeviceIdsSchema);
const encodeDeviceIds = Schema.encodeSync(DeviceIdsSchema);

export interface ThisMachineDevice {
  readonly idFor: (userId: string) => Effect.Effect<string>;
  readonly renewFor: (userId: string) => Effect.Effect<string>;
}

export interface ThisMachineDeviceParts {
  readonly stateRoot: string;
  readonly hostDeviceId: Effect.Effect<Option.Option<string>>;
  readonly createId: () => string;
}

export const enrolledHostDeviceId = (hostStateRoot: string, serviceOrigin: string) =>
  Effect.map(
    readHostDevice(hostStateRoot),
    Option.flatMap((record) =>
      record.refused !== true &&
      URL.canParse(record.serviceOrigin) &&
      new URL(record.serviceOrigin).origin === serviceOrigin
        ? Option.some(record.deviceId)
        : Option.none(),
    ),
  );

export const openThisMachineDevice = Effect.fnUntraced(function* (parts: ThisMachineDeviceParts) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const oneAtATime = (yield* Semaphore.make(1)).withPermits(1);
  const file = path.join(parts.stateRoot, DEVICE_IDS_FILE);
  const settled = new Map<string, string>();

  const unreadable = (reason: string) =>
    Effect.as(
      Effect.logWarning(`${DEVICE_IDS_FILE} was not read and is left as it is: ${reason}`),
      Option.none<DeviceIds>(),
    );

  const kept = fileSystem.readFileString(file).pipe(
    Effect.flatMap(decodeDeviceIds),
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedSome(NO_DEVICE_IDS)),
    Effect.catchTags({
      PlatformError: (error) => unreadable(error.reason._tag),
      SchemaError: () => unreadable("it does not hold device ids"),
    }),
  );

  const keep = (ids: DeviceIds) =>
    Effect.gen(function* () {
      yield* fileSystem.makeDirectory(parts.stateRoot, { recursive: true });
      const written = `${file}.writing`;
      yield* fileSystem.writeFileString(written, `${encodeDeviceIds(ids)}\n`);
      yield* fileSystem.rename(written, file);
    }).pipe(Effect.ignore);

  const keptOr = (userId: string, fresh: Effect.Effect<string>) =>
    oneAtATime(
      Effect.gen(function* () {
        const known = settled.get(userId);

        if (known !== undefined) return known;
        const ids = yield* kept;
        const held = Option.flatMap(ids, (all) => Option.fromUndefinedOr(all[userId]));

        if (Option.isSome(held)) {
          settled.set(userId, held.value);

          return held.value;
        }

        const id = yield* fresh;
        settled.set(userId, id);

        if (Option.isSome(ids)) yield* keep({ ...ids.value, [userId]: id });

        return id;
      }),
    );

  const idFor = (userId: string) =>
    keptOr(userId, Effect.map(parts.hostDeviceId, Option.getOrElse(parts.createId)));

  const renewFor = (userId: string) =>
    oneAtATime(
      Effect.gen(function* () {
        const id = parts.createId();
        settled.set(userId, id);
        const ids = yield* kept;

        if (Option.isSome(ids)) yield* keep({ ...ids.value, [userId]: id });

        return id;
      }),
    );

  return { idFor, renewFor } satisfies ThisMachineDevice;
});
