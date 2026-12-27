import { expect, it } from "@effect/vitest";
import { Effect, Layer, Logger, Option, Path } from "effect";
import { memoryFileSystem } from "./testing/memory-file-system.js";
import { openThisMachineDevice } from "./this-machine-device.js";

const DEVICE_IDS_PATH = "/state/mac-device.json";
const CORRUPT = '{"ada":"device-ada","grace":"dev';

it.effect("a corrupt device-id file is reported and not overwritten", () => {
  const { files, layer } = memoryFileSystem();
  files.set(DEVICE_IDS_PATH, CORRUPT);
  const reported: string[] = [];

  return Effect.gen(function* () {
    let made = 0;

    const device = yield* openThisMachineDevice({
      stateRoot: "/state",
      hostDeviceId: Effect.succeed(Option.none()),
      createId: () => `device-new-${++made}`,
    });

    expect(yield* device.idFor("ada")).toBe("device-new-1");
    expect(yield* device.idFor("ada")).toBe("device-new-1");
    expect(reported).toEqual([expect.stringContaining("mac-device.json was not read")]);

    expect(yield* device.renewFor("ada")).toBe("device-new-2");
    expect(yield* device.idFor("ada")).toBe("device-new-2");
    expect(files.get(DEVICE_IDS_PATH)).toBe(CORRUPT);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        layer,
        Path.layer,
        Logger.layer([Logger.make(({ message }) => void reported.push(String(message)))]),
      ),
    ),
  );
});
